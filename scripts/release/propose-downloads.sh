#!/usr/bin/env bash
set -euo pipefail

# checkout fetches main and all branch tips after acquiring the job's shared lock.
branch=automation/release-downloads
ref="refs/heads/$branch"
pending=()
expected=""
if expected=$(git rev-parse --verify --quiet "refs/remotes/origin/$branch"); then
  pending=("$RUNNER_TEMP/pending-downloads.md")
  git show "$expected:README.md" > "${pending[0]}"
fi
node scripts/release/update-downloads.mjs "${pending[@]}"
if git diff --quiet -- README.md; then exit 0; fi

git add -- README.md
if [[ -z "$expected" ]] || ! git diff --cached --quiet "$expected" || git merge-base --is-ancestor "$expected" HEAD; then
  git config user.name 'github-actions[bot]'
  git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
  git commit -m "Aktualisiere öffentliche Installationsdownloads"
  git push --force-with-lease="$ref:$expected" origin "HEAD:$ref"
fi
open=$(gh pr list --base main --head "$branch" --state open --json number --jq '.[].number')
if [[ -z "$open" ]]; then
  gh pr create --base main --head "$branch" \
    --title "Öffentliche Installationsdownloads aktualisieren" \
    --body "Aktualisiert die Downloadtabelle mit der höchsten vollständig veröffentlichten 0.x-Testversion. Alle sechs Installer waren ohne Anmeldung erreichbar. Bitte die README-Vorschau prüfen."
fi
