#!/usr/bin/env bash
# Removes the repo's working files from a folder that is about to be published, so the live site serves pages and
# assets only. Without it, anyone could open wholesomegirlies.xyz/CLAUDE.md, /rules/, /scripts/ or /pricing.md.
#   bash scripts/strip-working-files.sh <folder>
# Runs only on a build machine (Cloudflare Pages sets CF_PAGES, GitHub Actions sets GITHUB_ACTIONS), never on a
# working copy, because it deletes files. The page check runs before it, on the full repo.
# Stays published on purpose: campaign.json (functions/_lib/campaign-redirect.js reads it through ASSETS), llms.txt,
# robots.txt, sitemap.xml, the IndexNow key file, LICENSE and NOTICE.
set -euo pipefail
DIR="${1:?usage: strip-working-files.sh <folder>}"
if [ -z "${CF_PAGES:-}" ] && [ "${GITHUB_ACTIONS:-}" != "true" ]; then
  echo "strip-working-files: not on a build machine, nothing removed."; exit 0
fi
WORKING=(CLAUDE.md README.md LAUNCH-CHECKLIST.md pricing.md rules scripts serve.py .github .gitignore)
for f in "${WORKING[@]}"; do
  if [ -e "$DIR/$f" ]; then rm -rf "${DIR:?}/$f"; echo "strip-working-files: removed $f"; fi
done
