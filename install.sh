#!/usr/bin/env sh
set -eu

HERDR_HOME="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)

mkdir -p "$HERDR_HOME/layouts" "$HERDR_HOME/themes" "$HERDR_HOME/mods"
cp "$SCRIPT_DIR/layouts/seahawks.json" "$SCRIPT_DIR/layouts/seahawks.svg" "$HERDR_HOME/layouts/"
cp "$SCRIPT_DIR/themes/seahawks.json" "$HERDR_HOME/themes/"

for mod in "$SCRIPT_DIR"/mods/seahawks-*; do
  name=$(basename "$mod")
  mkdir -p "$HERDR_HOME/mods/$name"
  cp -R "$mod/"* "$HERDR_HOME/mods/$name/"
done

echo "Installed Seahawks theme, layout, and mods into $HERDR_HOME"
echo "Optional: merge keys.json into $HERDR_HOME/keys.json for Cmd+Shift+A/M/G/E shortcuts."
if command -v herdr-app >/dev/null 2>&1; then
  herdr-app do layout.switch --name seahawks >/dev/null 2>&1 || true
fi
