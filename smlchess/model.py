"""Move vocabulary, causal model, and legal inference."""
from collections import Counter
from dataclasses import dataclass
from random import choice

import chess
import torch
from torch import nn

PAD, BOS, IGNORE = 0, 1, -100


def _vocabulary():
    moves = ["<pad>", "<bos>"]
    for source in chess.SQUARES:
        for target in chess.SQUARES:
            dx = abs(chess.square_file(source) - chess.square_file(target))
            dy = abs(chess.square_rank(source) - chess.square_rank(target))
            if source != target and (dx == dy or dx == 0 or dy == 0 or sorted((dx, dy)) == [1, 2]):
                moves.append(chess.square_name(source) + chess.square_name(target))
    for rank, direction in ((6, 1), (1, -1)):
        for file in range(8):
            for target_file in range(max(0, file - 1), min(8, file + 2)):
                prefix = chess.square_name(chess.square(file, rank)) + chess.square_name(
                    chess.square(target_file, rank + direction)
                )
                moves.extend(prefix + piece for piece in "qrbn")
    return tuple(moves)


MOVES = _vocabulary()
MOVE_IDS = {move: i for i, move in enumerate(MOVES)}


@dataclass(frozen=True)
class ModelConfig:
    context: int = 96
    width: int = 96
    heads: int = 4
    layers: int = 3


class MoveModel(nn.Module):
    def __init__(self, config: ModelConfig):
        super().__init__()
        self.config = config
        self.token = nn.Embedding(len(MOVES), config.width)
        self.position = nn.Embedding(config.context, config.width)
        self.blocks = nn.ModuleList(
            nn.TransformerEncoderLayer(
                config.width, config.heads, dim_feedforward=4 * config.width,
                dropout=0.0, activation="gelu", batch_first=True, norm_first=True,
            )
            for _ in range(config.layers)
        )
        self.norm = nn.LayerNorm(config.width)
        self.register_buffer(
            "causal", torch.ones(config.context, config.context, dtype=torch.bool).triu(1),
            persistent=False,
        )
        for param in (self.token.weight, self.position.weight):
            nn.init.normal_(param, std=0.02)

    def forward(self, tokens, *, last_only=False, at=None):
        n = tokens.shape[1]
        x = self.token(tokens) + self.position(torch.arange(n, device=tokens.device))
        for block in self.blocks:
            x = block(x, src_mask=self.causal[:n, :n], is_causal=True)
        if at is not None:
            x = x[torch.arange(x.shape[0], device=x.device), at]
        elif last_only:
            x = x[:, -1]
        return nn.functional.linear(self.norm(x), self.token.weight)


def load_checkpoint(path, device="cpu"):
    saved = torch.load(path, map_location="cpu", weights_only=True)
    if saved.get("version") == 1:
        model = MoveModel(ModelConfig(**saved["config"]))
    elif saved.get("version") == 2:
        from .board_model import BoardConfig, build_board_model
        model = build_board_model(BoardConfig(**saved["config"]))
    else:
        raise ValueError("Unsupported checkpoint format")
    model.load_state_dict(saved["weights"])
    return model.to(device).eval()


def legal_move_ids(board):
    return [(move, MOVE_IDS[move.uci()]) for move in board.legal_moves]


def position_key(board):
    """Repetition identity: pieces, side to move, rights and legal en passant."""
    return board.epd(en_passant="legal")


def repetition_counts(board):
    """Count reachable past positions without mutating the game board."""
    past = board.copy()
    counts = Counter({position_key(past): 1})
    while past.move_stack:
        move = past.pop()
        if past.is_irreversible(move):
            break
        counts[position_key(past)] += 1
    return counts


def prefer_fresh_positions(board, candidates):
    if not board.move_stack or len(candidates) < 2:
        return candidates
    counts = repetition_counts(board)
    probe = board.copy(stack=False)
    repetition = []
    for move, _ in candidates:
        probe.push(move)
        repetition.append(counts[position_key(probe)])
        probe.pop()
    lowest = min(repetition)
    return [candidate for candidate, visits in zip(candidates, repetition) if visits == lowest]


@torch.inference_mode()
def choose_move(model, board, *, avoid_repetition=True, top_k=1, lookahead=False):
    """Choose a legal policy move, optionally reranked by the tactical guard."""
    candidates = legal_move_ids(board)
    if not candidates or board.is_game_over():
        return None
    all_candidates = candidates
    if avoid_repetition:
        candidates = prefer_fresh_positions(board, candidates)
    if hasattr(model, "score_board"):
        scores = model.score_board(board)
    else:
        ids = [BOS] + [MOVE_IDS[move.uci()] for move in board.move_stack]
        tokens = torch.tensor([ids[-model.config.context:]], device=model.token.weight.device)
        scores = model(tokens, last_only=True)[0]
    if lookahead:
        from .lookahead import weighted_choice
        legal = scores[[token for _, token in all_candidates]].detach().cpu().tolist()
        ranked = sorted(((move, score) for (move, _), score in zip(all_candidates, legal)),
                        key=lambda pair: pair[1], reverse=True)
        return weighted_choice(board, ranked, {move for move, _ in candidates}, top_k)
    legal_scores = scores[[token for _, token in candidates]]
    count = min(top_k, len(candidates))
    if count == 1:
        return candidates[int(legal_scores.argmax().item())][0]
    shortlist = legal_scores.argsort(descending=True, stable=True)[:count].tolist()
    return candidates[choice(shortlist)][0]
