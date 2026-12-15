"""Use an installed native Stockfish through the standard UCI protocol."""
import os
from pathlib import Path
from shutil import which

import chess.engine

PRESETS = {
    "stockfish-easy": ("Stockfish Easy", 0),
    "stockfish-medium": ("Stockfish Medium", 5),
    "stockfish-strong": ("Stockfish Strong", 20),
}
NODE_BUDGET = 12_000


def executable():
    configured = os.environ.get("SLMCHESS_STOCKFISH")
    if configured is not None:
        return which(configured)
    return which("stockfish") or next(
        (str(path) for name in ("/opt/homebrew/bin/stockfish", "/usr/local/bin/stockfish")
         if (path := Path(name)).is_file() and os.access(path, os.X_OK)),
        None,
    )


def choose(path, board, skill):
    with chess.engine.SimpleEngine.popen_uci([path], timeout=5.0) as engine:
        result = engine.play(board, chess.engine.Limit(nodes=NODE_BUDGET),
                             options={"Skill Level": skill, "Threads": 1, "Hash": 16})
        return result.move, engine.id.get("name", "Stockfish")


def evaluate(path, board):
    """Return a fixed-budget analysis from White's point of view."""
    with chess.engine.SimpleEngine.popen_uci([path], timeout=5.0) as engine:
        result = engine.analyse(board, chess.engine.Limit(nodes=16_000),
                                options={"Skill Level": 20, "Threads": 1, "Hash": 16})
        value = result["score"].white()
        return {"cp": value.score(), "mate": value.mate()}
