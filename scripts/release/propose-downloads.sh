#!/usr/bin/env bash
set -euo pipefail

# Keep the entry point used by older tags, which check out main for this job.
git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'

for attempt in 1 2 3; do
  node scripts/release/update-downloads.mjs
  if git diff --quiet -- README.md; then exit 0; fi
  base=$(git rev-parse HEAD)
  git commit -m "Aktualisiere öffentliche Installationsdownloads" -- README.md
  if git push origin HEAD:refs/heads/main; then exit 0; fi

  # Regenerate on top of concurrent changes instead of forcing a stale table.
  git fetch origin refs/heads/main
  next=$(git rev-parse FETCH_HEAD)
  if [[ "$next" == "$base" || "$attempt" == 3 ]]; then exit 1; fi
  git merge-base --is-ancestor "$base" "$next"
  git switch --detach "$next"
done
