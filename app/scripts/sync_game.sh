#!/usr/bin/env bash
# Copy the browser side of the game (reachy-mini-potion-lab) into the app's static/ folder.
#
#   scripts/sync_game.sh <path to the game repository, reachy-mini-potion-lab> [destination]
#
# Copies <game>/web/* to the destination (default: src/reachy_mini_potion_lab/static/) and
# <game>/content/ to <destination>/content/. The app serves that folder at the root of
# http://<robot>:7860/, so the page keeps its paths (/main.js, /styles/..., /content/...).
# Only web/ and content/ are read: never local/ (first names), server/ or docs/.
# Files already in the destination stay unless the game has one with the same name, except
# content/, which is replaced as a whole. Then commit, and reinstall the app on the robot.
set -euo pipefail

if [[ $# -lt 1 || $# -gt 2 ]]; then
  echo "usage: $0 <path to the game repository, reachy-mini-potion-lab> [destination]" >&2
  exit 2
fi

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
game="$(cd "$1" && pwd)"
dest="${2:-$repo_root/src/reachy_mini_potion_lab/static}"

for required in "$game/web/index.html" "$game/web/main.js" "$game/content/emotions.json"; do
  if [[ ! -f "$required" ]]; then
    echo "error: $required not found; is $game the game repository?" >&2
    exit 1
  fi
done
mkdir -p "$dest"

# The page and its modules. Tests, the developers' demo page and macOS litter stay behind.
rsync -a --exclude '*.test.js' --exclude 'demo.html' --exclude '.DS_Store' "$game/web/" "$dest/"
# The game's content, replaced as a whole so a removed file does not linger.
rsync -a --delete --exclude '.DS_Store' "$game/content/" "$dest/content/"

# The desktop app's panel only reaches /static/ and /rpc: the page must load its files from /static/.
sed -i.bak -e 's#src="/main.js"#src="/static/main.js"#' -e 's#href="styles/lab.css"#href="/static/styles/lab.css"#' "$dest/index.html"
rm -f "$dest/index.html.bak"
grep -q 'src="/static/main.js"' "$dest/index.html" || { echo "error: index.html was not rewritten for /static/" >&2; exit 1; }

echo "Synced $game/web and $game/content into $dest"
