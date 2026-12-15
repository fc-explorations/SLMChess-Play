#!/bin/bash
# Build a relocatable Apple silicon app from this public player checkout.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(uname -m)" == arm64 ]] || { echo "Build on Apple silicon." >&2; exit 1; }
if [[ $# != 1 || ! -d "$1" ]]; then echo "Usage: $0 /absolute/existing/output-directory" >&2; exit 2; fi
output="$(cd "$1" && pwd)"
app="$output/SLMChess.app"
[[ ! -e "$app" ]] || { echo "Already exists: $app" >&2; exit 2; }
version=$(python3 -c 'import json; print(json.load(open("checkpoints/MANIFEST.json"))["runtime_bundle_version"])')
python_version=3.12.13
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
UV_PYTHON_INSTALL_DIR="$scratch/python" uv python install "$python_version" --no-bin
python_root="$scratch/python/cpython-$python_version-macos-aarch64-none"
[[ -x "$python_root/bin/python3.12" ]]
resources="$app/Contents/Resources"
runtime="$resources/python"
player="$resources/player"
mkdir -p "$app/Contents/MacOS" "$resources" "$player"
ditto "$python_root" "$runtime"
# Populate only the pinned runtime; never copy a developer virtualenv or cache.
uv pip install --python "$runtime/bin/python3.12" --target "$runtime/lib/python3.12/site-packages" --no-compile-bytecode -r requirements-play.txt
third_party="$resources/ThirdParty"
mkdir -p "$third_party" "$resources/engines"
fetch_pinned() {
  curl -fLsS --retry 2 "$1" -o "$2"
  [[ "$(shasum -a256 "$2" | awk '{print $1}')" == "$3" ]]
}
stockfish_url="https://github.com/official-stockfish/Stockfish/releases/download/sf_19/stockfish-macos-universal.tar.gz"
stockfish_sha=a1f0e3bcc5a6927a11fe6fc8e54a779754645f3c2bae2cf13420fd1957adaa77
if [[ -n "${SLMCHESS_STOCKFISH_ARCHIVE:-}" ]]; then
  cp "$SLMCHESS_STOCKFISH_ARCHIVE" "$scratch/stockfish.tar.gz"
  [[ "$(shasum -a256 "$scratch/stockfish.tar.gz" | awk '{print $1}')" == "$stockfish_sha" ]]
else
  fetch_pinned "$stockfish_url" "$scratch/stockfish.tar.gz" "$stockfish_sha"
fi
mkdir "$scratch/upstream"
tar -xzf "$scratch/stockfish.tar.gz" -C "$scratch/upstream"
stockfish="$scratch/upstream/stockfish"
xcrun lipo "$stockfish/stockfish-macos-universal" -thin arm64 -output "$resources/engines/stockfish"
chmod 755 "$resources/engines/stockfish"
codesign --force --sign - "$resources/engines/stockfish"
mkdir "$third_party/stockfish-19"
cp "$stockfish/"{Copying.txt,AUTHORS,README.md} "$third_party/stockfish-19/"
cp -R "$stockfish/"{src,scripts} "$third_party/stockfish-19/"
fetch_pinned "https://files.pythonhosted.org/packages/93/09/7d04d7581ae3bb8b598017941781bceb7959dd1b13e3ebf7b6a2cd843bc9/chess-1.11.2.tar.gz" "$third_party/chess-1.11.2-source.tar.gz" a8b43e5678fdb3000695bdaa573117ad683761e5ca38e591c4826eba6d25bb39
cp COPYING THIRD_PARTY.md "$third_party/"
for part in checkpoints docs smlchess web; do
  mkdir -p "$player/$part"
  rsync -a --exclude '__pycache__' --exclude '*.pyc' --exclude '.DS_Store' "$part/" "$player/$part/"
done
cp README.md requirements-play.txt COPYING THIRD_PARTY.md "$player/"
cp macos/server.py "$player/native_server.py"
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>SLMChess</string>
<key>CFBundleIconFile</key><string>AppIcon</string>
<key>CFBundleIdentifier</key><string>com.fc-explorations.slmchess-play</string>
<key>CFBundleName</key><string>SLMChess</string>
<key>CFBundleDisplayName</key><string>SLMChess</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$version</string>
<key>CFBundleVersion</key><string>$version</string>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST
xcrun --sdk macosx swiftc -parse-as-library -O -target arm64-apple-macos14.0 macos/SLMChess.swift -o "$app/Contents/MacOS/SLMChess"
icon_work="$scratch/icon"
mkdir "$icon_work"
mkdir "$icon_work/AppIcon.iconset"
for s in 16 32 128 256 512; do
  rsvg-convert -w "$s" -h "$s" macos/AppIcon.svg -o "$icon_work/AppIcon.iconset/icon_${s}x${s}.png"
  rsvg-convert -w "$((s*2))" -h "$((s*2))" macos/AppIcon.svg -o "$icon_work/AppIcon.iconset/icon_${s}x${s}@2x.png"
done
iconutil -c icns "$icon_work/AppIcon.iconset" -o "$resources/AppIcon.icns"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
plutil -lint "$app/Contents/Info.plist"
printf '%s\n' "$app"
