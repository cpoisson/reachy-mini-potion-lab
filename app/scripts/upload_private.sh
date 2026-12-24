#!/usr/bin/env bash
# Upload this app to its Hugging Face Space, cpoisson/reachy_mini_potion_lab.
#
#   scripts/upload_private.sh
#
# Run it yourself, from a clean checkout, logged in with `hf auth login`. It uploads the
# repository folder except the patterns of scripts/publish_files.txt (tests, scripts, caches,
# secrets), and deletes from the Space every file that is not in this upload (`--delete '*'`), so a
# file removed here also disappears there (Hugging Face never deletes .gitattributes this way).
# `--private` only matters if the Space does not exist yet: it is then created private. It never
# changes the visibility of an existing Space.
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

if [[ -n "$(git status --porcelain)" ]]; then
  echo "error: uncommitted changes; commit them first so the Space matches a commit" >&2
  exit 1
fi

excludes=()
while IFS= read -r pattern; do
  [[ -z "$pattern" || "$pattern" == \#* ]] && continue
  excludes+=(--exclude "$pattern")
done < scripts/publish_files.txt

hf upload cpoisson/reachy_mini_potion_lab . . \
  --repo-type space \
  --private \
  "${excludes[@]}" \
  --delete '*' \
  --commit-message "Upload $(git rev-parse --short HEAD)"
