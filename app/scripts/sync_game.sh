#!/usr/bin/env bash
# Copy the browser side of the game (../web and ../content) into the app's static/ folder:
#
#   app/scripts/sync_game.sh
#
# web/ goes to src/reachy_mini_potion_lab/static/ and content/ to static/content/. The app serves that folder
# at the root of http://<robot>:7860/ and under /static/, where the desktop app's panel reaches it.
# It also writes the app's fallback persona (the locked profile) from the French pack. Git ignores both:
# deploy.sh makes them again for each upload. Run it before the app's tests or a local install.
set -euo pipefail

app="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
game="$(cd "$app/.." && pwd)"
dest="$app/src/reachy_mini_potion_lab/static"
profile="$app/profiles/_reachy_mini_potion_lab_locked_profile/profile.md"

for required in "$game/web/index.html" "$game/web/main.js" "$game/content/emotions.json" \
  "$game/content/fr/instructions.txt" "$game/content/fr/greeting.txt"; do
  if [[ ! -f "$required" ]]; then
    echo "error: $required not found" >&2
    exit 1
  fi
done
mkdir -p "$dest" "$(dirname "$profile")"

# The page and its modules. Tests, the developers' demo page and macOS litter stay behind.
rsync -a --delete --exclude '/content/' --exclude '*.test.js' --exclude 'demo.html' --exclude '.DS_Store' \
  "$game/web/" "$dest/"
# The game's content, replaced as a whole so a removed file does not linger.
rsync -a --delete --exclude '.DS_Store' "$game/content/" "$dest/content/"

# The desktop app's panel only reaches /static/ and /rpc: the page must load its files from /static/.
sed -i.bak -e 's#src="/main.js"#src="/static/main.js"#' -e 's#href="styles/lab.css"#href="/static/styles/lab.css"#' "$dest/index.html"
rm -f "$dest/index.html.bak"
grep -q 'src="/static/main.js"' "$dest/index.html" || { echo "error: index.html was not rewritten for /static/" >&2; exit 1; }

# The fallback persona (used when the page has not sent its own): the French pack.
greeting="$(tr '\n' ' ' <"$dest/content/fr/greeting.txt" | sed -e 's/[[:space:]]*$//' -e 's/\\/\\\\/g' -e 's/"/\\"/g')"
{
  printf '%s\n' '+++' 'schema_version = 1' 'voice = "Aiden"' 'default_tools = [' \
    '  "play_emotion",' '  "stop_emotion",' '  "dance",' '  "stop_dance",' '  "move_head",' '  "idle_do_nothing",' ']'
  printf 'greeting = "%s"\n' "$greeting"
  printf '%s\n\n' '+++'
  cat "$dest/content/fr/instructions.txt"
} >"$profile"

echo "Synced $game/web and $game/content into $dest"
