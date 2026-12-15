"""A compact move-language model conditioned on the actual position."""
from dataclasses import asdict, dataclass

import chess
import numpy as np
import torch
from torch import nn

from .model import BOS, MOVE_IDS, MOVES, PAD


@dataclass(frozen=True)
class BoardConfig:
    width: int = 160
    heads: int = 5
    layers: int = 4
    history: int = 8
    architecture: str = "patch"
    history_layers: int = 2
    board_groups: int = 8
    identity_tail: int = 0


def board_features(board):
    """Twelve piece bitboards, legal en passant and six scalar flags."""
    pieces = [board.pieces_mask(kind, color)
              for color in (chess.WHITE, chess.BLACK) for kind in chess.PIECE_TYPES]
    ep = (1 << board.ep_square) if board.has_legal_en_passant() else 0
    flags = [board.turn, board.has_kingside_castling_rights(chess.WHITE),
             board.has_queenside_castling_rights(chess.WHITE),
             board.has_kingside_castling_rights(chess.BLACK),
             board.has_queenside_castling_rights(chess.BLACK),
             min(board.halfmove_clock, 100)]
    return np.asarray([*pieces, ep], dtype="<u8"), np.asarray(flags, dtype=np.uint8)


def position_arrays(board):
    masks, flags = board_features(board)
    return np.unpackbits(masks.view(np.uint8), bitorder="little").reshape(13, 8, 8), flags


def recent_tokens(moves, length):
    tokens = ([BOS] + [MOVE_IDS[move.uci()] for move in moves[-length:]])[-length:]
    return [PAD] * (length - len(tokens)) + tokens


class BoardMoveModel(nn.Module):
    def __init__(self, config=BoardConfig()):
        super().__init__()
        self.config = config
        w = config.width
        # 16 spatial patches, one state token, and the recent move sequence.
        self.patch = nn.Conv2d(13, w, kernel_size=2, stride=2)
        self.flags = nn.Linear(6, w)
        self.move_tokens = nn.Embedding(len(MOVES), w)
        self.positions = nn.Parameter(torch.empty(17 + config.history, w))
        nn.init.normal_(self.positions, std=.02)
        self.blocks = nn.ModuleList(
            nn.TransformerEncoderLayer(w, config.heads, 4 * w, dropout=0,
                                       activation="gelu", batch_first=True, norm_first=True)
            for _ in range(config.layers)
        )
        self.norm = nn.LayerNorm(w)
        self.head = nn.Linear(w, len(MOVES))

    def forward(self, planes, flags, history):
        features = flags.float()
        features = torch.cat((features[:, :5], features[:, 5:] / 100), dim=1)
        x = torch.cat((self.flags(features)[:, None], self.patch(planes.float()).flatten(2).transpose(1, 2),
                       self.move_tokens(history)), dim=1) + self.positions
        for block in self.blocks:
            x = block(x)
        return self.head(self.norm(x[:, 0]))

    def score_board(self, board):
        device = self.positions.device
        planes, flags = position_arrays(board)
        return self(torch.as_tensor(planes[None], device=device),
                    torch.as_tensor(flags[None], device=device),
                    torch.tensor([recent_tokens(board.move_stack, self.config.history)], device=device))[0]


class ResidualBoardBlock(nn.Module):
    def __init__(self, width, groups=8):
        super().__init__()
        self.convs = nn.Sequential(
            nn.Conv2d(width, width, 3, padding=1, bias=False),
            nn.GroupNorm(groups, width), nn.SiLU(),
            nn.Conv2d(width, width, 3, padding=1, bias=False),
            nn.GroupNorm(groups, width),
        )

    def forward(self, x):
        return torch.nn.functional.silu(x + self.convs(x))


class SpatialMoveModel(BoardMoveModel):
    """Produce move-token logits by combining the origin and destination squares."""

    def __init__(self, config):
        nn.Module.__init__(self)
        self.config = config
        w = config.width
        self.positions = nn.Parameter(torch.zeros(1, w, 8, 8))
        nn.init.normal_(self.positions, std=.02)
        self.stem = nn.Conv2d(13, w, 3, padding=1)
        self.flags = nn.Linear(6, w)
        self.move_tokens = nn.Embedding(len(MOVES), 16)
        self.recent = nn.Linear(16 * config.history, w)
        self.blocks = nn.Sequential(*(ResidualBoardBlock(w) for _ in range(config.layers)))
        self.source = nn.Conv2d(w, 32, 1)
        self.target = nn.Conv2d(w, 32, 1)
        self.promotion = nn.Conv2d(w, 5, 1)
        self.prior = nn.Linear(w, len(MOVES))
        index, ends, suffixes = [], [], []
        for uci in MOVES:
            move = chess.Move.from_uci(uci) if not uci.startswith("<") else chess.Move.null()
            index.append(move.from_square * 64 + move.to_square)
            ends.append(move.to_square)
            suffixes.append((None, chess.QUEEN, chess.ROOK, chess.BISHOP, chess.KNIGHT).index(move.promotion))
        for name, values in (("pairs", index), ("ends", ends), ("suffixes", suffixes)):
            self.register_buffer(name, torch.tensor(values), persistent=False)

    def history_features(self, history):
        return self.recent(self.move_tokens(history).flatten(1))

    def forward(self, planes, flags, history):
        flags = flags.float()
        flags = torch.cat((flags[:, :5], flags[:, 5:] / 100), dim=1)
        state = self.flags(flags) + self.history_features(history)
        board = self.blocks(self.stem(planes.float()) + self.positions + state[:, :, None, None])
        source = self.source(board).flatten(2).transpose(1, 2)
        target = self.target(board).flatten(2)
        scores = (source @ target).flatten(1)[:, self.pairs] / (32 ** .5)
        promotion = self.promotion(board).flatten(2)[:, self.suffixes, self.ends]
        return scores + promotion + self.prior(board.mean((2, 3)))


def build_board_model(config):
    if config.architecture == "patch":
        return BoardMoveModel(config)
    if config.architecture == "spatial":
        return SpatialMoveModel(config)
    if config.architecture == "relative":
        return RelativeMoveModel(config)
    if config.architecture == "relative-history-transformer":
        return HistoryTransformerMoveModel(config)
    raise ValueError(f"Unknown board model architecture: {config.architecture}")


class GatedBoardBlock(ResidualBoardBlock):
    """Use the whole board to decide which local features matter."""
    def __init__(self, width, groups=8, identity_residual=False):
        super().__init__(width, groups)
        self.identity_residual = identity_residual
        self.gate = nn.Sequential(nn.Linear(width, width // 4), nn.SiLU(),
                                  nn.Linear(width // 4, width), nn.Sigmoid())

    def forward(self, x):
        update = self.convs(x)
        gate = self.gate(update.mean((2, 3)))[:, :, None, None]
        y = x + update * gate
        return y if self.identity_residual else torch.nn.functional.silu(y)


def mirror_move_index():
    result = [PAD, BOS]
    for uci in MOVES[2:]:
        move = chess.Move.from_uci(uci)
        mirrored = chess.Move(chess.square_mirror(move.from_square),
                              chess.square_mirror(move.to_square), promotion=move.promotion)
        result.append(MOVE_IDS[mirrored.uci()])
    return result


class RelativeMoveModel(SpatialMoveModel):
    """Give Black and White the same coordinates from the mover's perspective."""
    def __init__(self, config):
        super().__init__(config)
        self.blocks = nn.Sequential(*(
            GatedBoardBlock(config.width, config.board_groups, i >= config.layers - config.identity_tail)
            for i in range(config.layers)))
        self.register_buffer("mirror_ids", torch.tensor(mirror_move_index()), persistent=False)
        self.register_buffer("swap_pieces", torch.tensor([*range(6, 12), *range(6), 12]), persistent=False)
        self.register_buffer("swap_rights", torch.tensor([0, 3, 4, 1, 2, 5]), persistent=False)

    def forward(self, planes, flags, history):
        black = flags[:, 0] == 0
        planes = torch.where(black[:, None, None, None],
                             planes.index_select(1, self.swap_pieces).flip(2), planes)
        flags = torch.where(black[:, None], flags.index_select(1, self.swap_rights), flags)
        flags = torch.cat((torch.ones_like(flags[:, :1]), flags[:, 1:]), dim=1)
        history = torch.where(black[:, None], self.mirror_ids[history], history)
        logits = super().forward(planes, flags, history)
        return torch.where(black[:, None], logits.index_select(1, self.mirror_ids), logits)


class HistoryTransformerMoveModel(RelativeMoveModel):
    """A short move-sequence Transformer alongside the spatial board encoder."""

    def __init__(self, config):
        super().__init__(config)
        self.recent = nn.Linear(16 * 8, config.width)
        size = 48
        self.history_projection = nn.Linear(16, size)
        self.history_positions = nn.Parameter(torch.randn(1, config.history + 1, size) * .02)
        self.history_summary = nn.Parameter(torch.zeros(1, 1, size))
        self.history_attention = nn.ModuleList(
            nn.TransformerEncoderLayer(size, 4, 2 * size, dropout=0, activation="gelu",
                                       batch_first=True, norm_first=True)
            for _ in range(config.history_layers)
        )
        self.history_output = nn.Sequential(nn.LayerNorm(size), nn.Linear(size, config.width))
        nn.init.zeros_(self.history_output[-1].weight)
        nn.init.zeros_(self.history_output[-1].bias)

    def history_features(self, history):
        tokens = self.move_tokens(history)
        recent = self.recent(tokens[:, -8:].flatten(1))
        seq = torch.cat((self.history_projection(tokens), self.history_summary.expand(len(history), -1, -1)), 1)
        seq = seq + self.history_positions
        # PAD is not a move; the final summary token can attend to all observed moves.
        ignore = torch.cat((history.eq(PAD), torch.zeros_like(history[:, :1], dtype=torch.bool)), dim=1)
        for layer in self.history_attention:
            seq = layer(seq, src_key_padding_mask=ignore)
        return recent + self.history_output(seq[:, -1])
