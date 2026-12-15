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
# Populate only the locked runtime; never copy a developer virtualenv or cache.
# The public installer fetches python-chess separately on first launch.
sed '/^python-chess==/d' requirements-play.txt > "$scratch/requirements-bundle.txt"
uv pip install --python "$runtime/bin/python3.12" --target "$runtime/lib/python3.12/site-packages" --no-compile-bytecode -r "$scratch/requirements-bundle.txt"
"$runtime/bin/python3.12" -I -B -c 'from importlib.util import find_spec; assert find_spec("chess") is None'
for part in checkpoints docs smlchess web; do
  mkdir -p "$player/$part"
  rsync -a --exclude '__pycache__' --exclude '*.pyc' --exclude '.DS_Store' "$part/" "$player/$part/"
done
cp README.md requirements-play.txt "$player/"
cp macos/server.py "$player/native_server.py"
cp macos/first_launch.py "$player/native_first_launch.py"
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
