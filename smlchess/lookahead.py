"""Deterministic tactical scores for the policy shortlist, without a second model call."""

from math import exp, log
from random import choices

import chess

PIECE_POINTS = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9, chess.KING: 0}
SHORTLIST_SIZE = 5
LOG_HALF = -log(2)


def material(board, side):
    return sum(points * (board.pieces_mask(kind, side).bit_count()
                         - board.pieces_mask(kind, not side).bit_count())
               for kind, points in PIECE_POINTS.items() if points)


def is_mating_move(board, move):
    if not board.gives_check(move):
        return False
    board.push(move)
    try:
        return board.is_checkmate()
    finally:
        board.pop()


def reply_balance(board, move, side):
    """Worst material balance after a reply and an optional same-square recapture.

    None means the opponent can give immediate checkmate.
    """
    board.push(move)
    try:
        replies = list(board.legal_moves)
        if not replies:
            return 0  # Immediate mate is handled before calling this; this is stalemate.
        worst = float("inf")
        for reply in replies:
            capture = board.is_capture(reply)
            board.push(reply)
            try:
                if board.is_check() and board.is_checkmate():
                    return None
                balance = material(board, side)
                if capture:
                    for recapture in list(board.generate_legal_captures(to_mask=chess.BB_SQUARES[reply.to_square])):
                        board.push(recapture)
                        try:
                            balance = max(balance, material(board, side))
                        finally:
                            board.pop()
                worst = min(worst, balance)
            finally:
                board.pop()
        return worst
    finally:
        board.pop()


def weighted_choice(board, ranked, fresh, top_k):
    """Pick from policy-ranked (move, logit) pairs; safety outranks repetition."""
    probe = board.copy(stack=False)
    side = probe.turn
    for move, _ in ranked:
        if is_mating_move(probe, move):
            return move
    start = material(probe, side)
    preferred = [(move, logit) for move, logit in ranked if move in fresh][:SHORTLIST_SIZE]
    evaluated = set()

    def safe_scores(candidates, limit=None):
        scores = []
        for move, logit in candidates:
            if move in evaluated:
                continue
            evaluated.add(move)
            worst = reply_balance(probe, move, side)
            if worst is not None:
                loss = max(0, start - worst)
                scores.append((move, logit + LOG_HALF * loss))
                if limit is not None and len(scores) >= limit:
                    break
        return scores

    scores = safe_scores(preferred)
    if not scores:
        # Never play into a known mate just because all five proposals are unsafe.
        scores = safe_scores(ranked, SHORTLIST_SIZE)
    if not scores:
        # If all moves allow immediate mate, retain the policy/repetition choice.
        return preferred[0][0] if preferred else ranked[0][0]
    scores.sort(key=lambda candidate: candidate[1], reverse=True)
    shortlist = scores[:top_k]
    if len(shortlist) == 1:
        return shortlist[0][0]
    peak = shortlist[0][1]
    return choices([move for move, _ in shortlist],
                   weights=[exp(score - peak) for _, score in shortlist])[0]
