"""Policy routing for a position before the next move."""
from functools import lru_cache
from hashlib import sha256
import json
from pathlib import Path

PHASES = ("opening", "endgame")
CUTOFFS = {"opening": (6, 8, 10), "endgame": (4, 5, 6)}


def max_pieces(board):
    return max(board.occupied_co[side].bit_count() for side in (True, False))


def phase_for(ply, pieces, cutoffs):
    if cutoffs.get("endgame") and pieces <= cutoffs["endgame"]:
        return "endgame"
    if cutoffs.get("opening") and ply < 2 * cutoffs["opening"]:
        return "opening"
    return "general"


def config(directory):
    try:
        document = json.loads((directory / "phase-routing.json").read_text())
    except (OSError, ValueError):
        return {}
    return document if isinstance(document, dict) else {}


@lru_cache(maxsize=24)
def checkpoint_digest(path, modified_ns):
    return sha256(path.read_bytes()).hexdigest()


def routed_checkpoint(directory: Path, tier, board, routing, *, allow_opening=True):
    cutoffs = {}
    entry = routing.get(tier, {})
    if isinstance(entry, dict):
        for phase in PHASES:
            if phase == "opening" and not allow_opening:
                continue
            cutoff = entry.get(phase)
            if type(cutoff) is int and cutoff in CUTOFFS[phase] and (directory / f"{tier}-{phase}.pt").is_file():
                cutoffs[phase] = cutoff
    general = directory / f"{tier}.pt"
    phase = phase_for(board.ply(), max_pieces(board), cutoffs)
    if phase == "general":
        return general, phase
    try:
        if entry.get("baseline_sha256") != checkpoint_digest(general, general.stat().st_mtime_ns):
            return general, "general"
    except OSError:
        return general, "general"
    return directory / f"{tier}-{phase}.pt", phase
