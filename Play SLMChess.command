#!/bin/zsh
set -e
cd -- "${0:A:h}"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
export SLMCHESS_PORT="${SLMCHESS_PORT:-18765}"
url="http://127.0.0.1:$SLMCHESS_PORT"
ready() {
  /usr/bin/curl --noproxy '*' --max-time 1 -fsS "$url/api/models" 2>/dev/null |
    /usr/bin/grep -q '"tier":"strong"'
}
open_board() {
  if [[ "${SLMCHESS_NO_OPEN:-0}" != 1 ]]; then /usr/bin/open "$url/"; fi
}
if ready; then
  open_board
  exit 0
fi
if [[ ! -x .venv/bin/python ]]; then
  if [[ "$(uname -m)" != arm64 ]]; then
    print -u2 "The ready-to-play bundle supports Apple silicon Macs. Use a native (not Rosetta) Terminal."
    exit 1
  fi
  if ! command -v uv >/dev/null; then
    print -u2 "Install uv from https://docs.astral.sh/uv/getting-started/installation/ and run this launcher again."
    exit 1
  fi
  uv venv --python 3.12 .venv
fi
if [[ ! -f .venv/.slmchess-play-ready ]]; then
  if ! .venv/bin/python -c 'import flask, chess, numpy, torch' >/dev/null 2>&1; then
    if ! command -v uv >/dev/null; then
      print -u2 "Install uv from https://docs.astral.sh/uv/getting-started/installation/ and run this launcher again."
      exit 1
    fi
    uv pip install --python .venv/bin/python -r requirements-play.txt
    .venv/bin/python -c 'import flask, chess, numpy, torch'
  fi
  touch .venv/.slmchess-play-ready
fi
if [[ "${SLMCHESS_NO_OPEN:-0}" != 1 ]]; then
  (
    for _ in {1..100}; do
      if ready; then open_board; exit; fi
      sleep .2
    done
  ) &
fi
exec .venv/bin/python -m smlchess.app
