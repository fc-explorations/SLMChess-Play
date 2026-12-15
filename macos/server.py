"""Start the packaged player on loopback and bind its lifetime to the GUI."""
import os
from pathlib import Path
import sys
from threading import Thread
import time

from native_first_launch import ensure_chess


def stop_when_parent_exits(owner):
    while os.getppid() == owner:
        time.sleep(0.5)
    os._exit(0)


if __name__ == "__main__":
    readiness = Path(sys.argv[1])
    owner = int(sys.argv[2])
    Thread(target=stop_when_parent_exits, args=(owner,), daemon=True).start()
    try:
        ensure_chess()
    except Exception:
        readiness.with_suffix(".error").write_text(
            "The first launch needs internet to install the chess library from PyPI. Check your connection and open SLMChess again."
        )
        raise
    import torch
    from werkzeug.serving import make_server
    from smlchess.app import create_app

    torch.set_num_threads(min(4, torch.get_num_threads()))
    app = create_app()
    try:
        server = make_server("127.0.0.1", 18770, app, threaded=True)
    except SystemExit:
        server = make_server("127.0.0.1", 0, app, threaded=True)
    temporary = readiness.with_suffix(".tmp")
    temporary.write_text(str(server.server_port))
    temporary.replace(readiness)
    server.serve_forever()
