"""Local web server for replaying and playing games with trained SLMChess models."""
from functools import lru_cache
import json
import os
from pathlib import Path
from pickle import UnpicklingError
from threading import Lock

import chess
import chess.engine
from flask import Flask, jsonify, request, send_from_directory
import torch

from . import stockfish_local
from .model import choose_move, load_checkpoint
from .lookahead import PIECE_POINTS
from .chess_phase import config as phase_config, routed_checkpoint

ROOT = Path(__file__).resolve().parents[1]
TIERS = {"weak": "Weak", "medium": "Medium", "strong": "Strong"}
MAX_PLIES = 1500
MAX_TOP_K = 10


def starting_board(fen):
    if fen is None:
        return chess.Board()
    if not isinstance(fen, str) or len(fen) > 256 or len(fen.split()) != 6:
        raise ValueError("Enter a complete six-field FEN.")
    try:
        board = chess.Board(fen)
    except ValueError as error:
        raise ValueError("Invalid FEN: " + str(error)) from error
    status = board.status()
    if status & (chess.STATUS_NO_WHITE_KING | chess.STATUS_NO_BLACK_KING | chess.STATUS_TOO_MANY_KINGS):
        raise ValueError("Place exactly one white king and one black king.")
    if status & chess.STATUS_PAWNS_ON_BACKRANK:
        raise ValueError("Pawns cannot be on the first or eighth rank.")
    if status & chess.STATUS_BAD_CASTLING_RIGHTS:
        raise ValueError("Castling rights do not match the king and rook positions.")
    if status & chess.STATUS_INVALID_EP_SQUARE:
        raise ValueError("The en passant square does not match this position.")
    if status != chess.STATUS_VALID:
        raise ValueError("This is not a legal starting position. Check the pieces and side to move.")
    return board


def replay(moves, fen=None):
    if not isinstance(moves, list) or len(moves) > MAX_PLIES:
        raise ValueError(f"moves must be a list of at most {MAX_PLIES} UCI moves")
    board = starting_board(fen)
    san = []
    for i, uci in enumerate(moves, 1):
        if board.is_game_over():
            raise ValueError(f"Game was already over before ply {i}")
        if not isinstance(uci, str) or len(uci) not in (4, 5):
            raise ValueError(f"Invalid UCI move at ply {i}")
        move = chess.Move.from_uci(uci)
        if move not in board.legal_moves:
            raise ValueError(f"Illegal move {uci} at ply {i}")
        san.append(board.san(move))
        board.push(move)
    return board, san


def material_summary(board):
    """Count actual captures by player and value the pieces still on the board."""
    summary = {"white": {"captured": [], "points": 0}, "black": {"captured": [], "points": 0}}
    for piece in board.piece_map().values():
        summary["white" if piece.color else "black"]["points"] += PIECE_POINTS[piece.piece_type]
    history = board.copy()
    while history.move_stack:
        move = history.pop()
        if history.is_capture(move):
            target = move.to_square
            if history.is_en_passant(move):
                target += -8 if history.turn else 8
            piece = history.piece_at(target)
            summary["white" if history.turn else "black"]["captured"].append(piece.symbol())
    for entry in summary.values():
        entry["captured"].reverse()
    return summary


def state(board, san):
    outcome = board.outcome()
    root_fen = board.root().fen(en_passant="fen")
    return {
        "initial_fen": None if root_fen == chess.STARTING_FEN else root_fen,
        "fen": board.fen(en_passant="fen"),
        "moves": [move.uci() for move in board.move_stack],
        "san": san,
        "pieces": {chess.square_name(square): piece.symbol() for square, piece in board.piece_map().items()},
        "material": material_summary(board),
        "turn": "white" if board.turn else "black",
        "legal": [] if outcome else [move.uci() for move in board.legal_moves],
        "last_move": board.peek().uci() if board.move_stack else None,
        "check": board.is_check(),
        "result": outcome.result() if outcome else None,
        "termination": outcome.termination.name.replace("_", " ").lower() if outcome else None,
    }


def create_app(directory=None):
    app = Flask(__name__, static_folder=None)
    app.config["MAX_CONTENT_LENGTH"] = 48 * 1024
    directory = Path(directory or os.environ.get("SLMCHESS_CHECKPOINTS", ROOT / "checkpoints")).resolve()
    model_lock = Lock()
    stockfish_lock = Lock()
    evaluation_lock = Lock()

    @lru_cache(maxsize=12)
    def model_for(path, modified_time):
        return load_checkpoint(path)

    @app.errorhandler(413)
    def too_large(_):
        return jsonify(detail="Move history is too large"), 413

    @app.get("/")
    def index():
        return send_from_directory(ROOT / "web", "index.html")

    @app.get("/<any(app.css,app.js):asset>")
    def asset_file(asset):
        return send_from_directory(ROOT / "web", asset)

    @app.get("/pieces/<any(chessnut,shapes,silhouette,graphic,merida):piece_set>/<filename>")
    def piece_image(piece_set, filename):
        if len(filename) != 6 or filename[0] not in "wb" or filename[1] not in "KQRBNP" or filename[2:] != ".svg":
            return jsonify(detail="Piece not found"), 404
        return send_from_directory(ROOT / "web" / "pieces" / piece_set, filename)

    @app.get("/api/models")
    def models():
        summary_path = directory / "summary.json"
        try:
            bands = json.loads(summary_path.read_text()).get("tiers", {})
        except (OSError, ValueError):
            bands = {}
        rows = [
            {"tier": tier, "label": label, "available": (directory / f"{tier}.pt").is_file(),
             "band": bands.get(tier, {}).get("band")}
            for tier, label in TIERS.items()
        ]
        installed = stockfish_local.executable() is not None
        rows.extend({"tier": key, "label": name, "available": installed}
                    for key, (name, _) in stockfish_local.PRESETS.items())
        return jsonify(models=rows)

    def request_state():
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            raise ValueError("Expected a JSON object")
        return payload, replay(payload.get("moves", []), payload.get("fen"))

    @app.post("/api/state")
    def current():
        try:
            _, (board, san) = request_state()
            return jsonify(state(board, san))
        except ValueError as error:
            return jsonify(detail=str(error)), 400

    @app.post("/api/evaluation")
    def evaluation():
        try:
            _, (board, _) = request_state()
        except ValueError as error:
            return jsonify(detail=str(error)), 400
        outcome = board.outcome()
        if outcome is not None:
            return jsonify(cp=None, mate=None, result=outcome.result())
        path = stockfish_local.executable()
        if not path:
            return jsonify(detail="Install Stockfish to evaluate positions."), 503
        if not evaluation_lock.acquire(blocking=False):
            return jsonify(detail="Stockfish is already evaluating a position."), 429
        try:
            return jsonify(stockfish_local.evaluate(path, board))
        except (OSError, TimeoutError, KeyError, chess.engine.EngineError):
            app.logger.warning("Local Stockfish evaluation unavailable", exc_info=True)
            return jsonify(detail="Stockfish could not evaluate this position."), 503
        finally:
            evaluation_lock.release()

    @app.post("/api/play")
    def play():
        try:
            payload, (board, san) = request_state()
        except ValueError as error:
            return jsonify(detail=str(error)), 400
        tier = payload.get("tier")
        if isinstance(tier, str) and tier in stockfish_local.PRESETS:
            _, skill = stockfish_local.PRESETS[tier]
            if board.is_game_over() or len(board.move_stack) >= MAX_PLIES:
                return jsonify(state(board, san))
            path = stockfish_local.executable()
            if not path:
                return jsonify(detail="Local Stockfish is unavailable. Install it and reload the board."), 503
            try:
                with stockfish_lock:
                    move, name = stockfish_local.choose(path, board, skill)
            except (OSError, TimeoutError, chess.engine.EngineError):
                app.logger.exception("Local Stockfish could not complete a move")
                return jsonify(detail="Local Stockfish could not complete the move."), 503
            if move is None or move not in board.legal_moves:
                return jsonify(detail="Stockfish did not return a legal move"), 500
            san.append(board.san(move))
            board.push(move)
            return jsonify({**state(board, san), "engine": name, "stockfish_skill": skill})
        if not isinstance(tier, str) or tier not in TIERS:
            return jsonify(detail="Choose Weak, Medium, Strong, or Stockfish"), 400
        top_k = payload.get("top_k", 1)
        if type(top_k) is not int or not 1 <= top_k <= MAX_TOP_K:
            return jsonify(detail=f"Choose a whole number from 1 to {MAX_TOP_K} for move variety"), 400
        lookahead = payload.get("lookahead", True)
        if type(lookahead) is not bool:
            return jsonify(detail="Lookahead must be on or off"), 400
        if board.is_game_over() or len(board.move_stack) >= MAX_PLIES:
            return jsonify(state(board, san))
        general = directory / f"{tier}.pt"
        if not general.is_file():
            return jsonify(detail=f"{TIERS[tier]} checkpoint is not trained yet"), 503
        custom = board.root().fen(en_passant="fen") != chess.STARTING_FEN
        path, phase = routed_checkpoint(directory, tier, board, phase_config(directory), allow_opening=not custom)
        with model_lock:
            try:
                model = model_for(path, path.stat().st_mtime_ns)
                if custom and not hasattr(model, "score_board"):
                    return jsonify(detail="This older model needs move history from the standard starting position."), 422
                move = choose_move(model, board, top_k=top_k, lookahead=lookahead)
            except (OSError, RuntimeError, ValueError, EOFError, UnpicklingError):
                if phase == "general":
                    app.logger.exception("Could not use %s checkpoint", tier)
                    return jsonify(detail=f"Could not use the {tier} checkpoint"), 503
                app.logger.warning("Could not use %s %s specialist; using its general model", tier, phase)
                try:
                    model = model_for(general, general.stat().st_mtime_ns)
                    if custom and not hasattr(model, "score_board"):
                        return jsonify(detail="This older model needs move history from the standard starting position."), 422
                    move = choose_move(model, board, top_k=top_k, lookahead=lookahead)
                    phase = "general"
                except (OSError, RuntimeError, ValueError, EOFError, UnpicklingError):
                    app.logger.exception("Could not use %s general checkpoint", tier)
                    return jsonify(detail=f"Could not use the {tier} checkpoint"), 503
        if move is None or move not in board.legal_moves:
            return jsonify(detail="Model did not return a legal move"), 500
        san.append(board.san(move))
        board.push(move)
        return jsonify({**state(board, san), "model_phase": phase, "lookahead": lookahead})

    return app


def main():
    torch.set_num_threads(min(4, torch.get_num_threads()))
    create_app().run(host="127.0.0.1", port=int(os.environ.get("SLMCHESS_PORT", "18765")))


if __name__ == "__main__":
    main()
