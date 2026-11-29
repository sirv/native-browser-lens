#!/usr/bin/env bash
# Every local check, in order; the first failure stops it. Run before each commit.
#   scripts/check.sh          TypeScript, unit tests, both browser builds
#   scripts/check.sh --e2e    also the end-to-end test (needs Chromium and a display, or xvfb-run)
set -euo pipefail
cd "$(dirname "$0")/../extension"

pnpm compile
pnpm test
pnpm build:firefox >/dev/null
if [[ "${1:-}" == "--e2e" ]]; then
  LENS_E2E=1 pnpm build >/dev/null
  # The test opens a share link on the built website.
  node ../site/deploy.mjs --dry-run >/dev/null
  pnpm test:e2e
fi
pnpm build >/dev/null
echo "All checks passed."
