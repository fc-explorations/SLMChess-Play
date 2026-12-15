#!/bin/bash
# Package a previously built SLMChess.app for the drag-to-Applications install.
set -euo pipefail
if [[ $# != 2 || ! -d "$1" || "$2" != *.dmg || -e "$2" ]]; then
  echo "Usage: $0 /path/to/SLMChess.app /path/to/new/SLMChess.dmg" >&2
  exit 2
fi
codesign --verify --strict "$1"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
ditto "$1" "$stage/SLMChess.app"
ln -s /Applications "$stage/Applications"
hdiutil create -quiet -format UDZO -imagekey zlib-level=5 -fs HFS+ -volname SLMChess -srcfolder "$stage" "$2"
hdiutil verify -quiet "$2"
(cd "$(dirname "$2")"; shasum -a 256 "$(basename "$2")" > "$(basename "$2").sha256")
