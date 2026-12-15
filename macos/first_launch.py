"""Install the pinned chess dependency from PyPI into the user's cache."""
from hashlib import sha256
from importlib.util import find_spec
import io
import os
from pathlib import Path, PurePosixPath
import shutil
import sys
import tarfile
import tempfile
from urllib.request import urlopen

VERSION = "1.11.2"
URL = ("https://files.pythonhosted.org/packages/93/09/"
       "7d04d7581ae3bb8b598017941781bceb7959dd1b13e3ebf7b6a2cd843bc9/chess-1.11.2.tar.gz")
DIGEST = "a8b43e5678fdb3000695bdaa573117ad683761e5ca38e591c4826eba6d25bb39"
SIZE = 6_131_385


def ready(path):
    return (path / "chess" / "__init__.py").is_file() and (path / "chess" / "engine.py").is_file()


def ensure_chess():
    """No network after the first successful setup; never write into the app."""
    if find_spec("chess") is not None:
        return
    cache_root = Path.home() / "Library" / "Application Support" / "SLMChess Play" / "dependencies"
    cache = cache_root / f"chess-{VERSION}-{DIGEST[:12]}"
    if not ready(cache):
        cache_root.mkdir(parents=True, exist_ok=True, mode=0o700)
        with urlopen(URL, timeout=15) as response:
            data = response.read(SIZE + 1)
        if len(data) != SIZE or sha256(data).hexdigest() != DIGEST:
            raise ValueError("The chess dependency download did not match its expected checksum.")
        stage = Path(tempfile.mkdtemp(dir=cache_root, prefix=".chess-"))
        try:
            with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as archive:
                for member in archive:
                    parts = PurePosixPath(member.name).parts
                    if not member.isfile() or not parts or parts[0] != f"chess-{VERSION}" or ".." in parts:
                        continue
                    target = PurePosixPath(*parts[1:])
                    is_module = (len(parts) >= 3 and parts[1] == "chess"
                                 and (target.suffix == ".py" or target.name == "py.typed"))
                    if not is_module and str(target) not in {"LICENSE", "COPYING", "README.rst"}:
                        continue
                    output = stage.joinpath(*target.parts)
                    output.parent.mkdir(exist_ok=True, parents=True)
                    with archive.extractfile(member) as source, output.open("xb") as destination:
                        shutil.copyfileobj(source, destination)
            if not ready(stage):
                raise ValueError("The downloaded archive did not contain the chess package.")
            try:
                os.rename(stage, cache)
            except OSError:
                if not ready(cache):
                    raise
        finally:
            if stage.exists():
                shutil.rmtree(stage)
    sys.path.insert(0, str(cache))
