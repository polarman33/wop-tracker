#!/usr/bin/env bash
# Builds Wop-Tracker-<version>-<arch>.dmg on a Mac (needs Node.js 18+). Normally not needed: PUSH_UPDATE.bat builds it online.
set -euo pipefail
cd "$(dirname "$0")"
npm install
node tools/set_repo.js
CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:mac
echo; echo 'Done. Your DMG is in the "dist" folder.'
