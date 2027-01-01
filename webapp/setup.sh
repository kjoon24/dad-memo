#!/usr/bin/env bash
# Google Cloud Shell에서 실행한다: bash webapp/setup.sh
set -euo pipefail
cd "$(dirname "$0")"
npm ci --no-fund --no-audit --loglevel=error
node scripts/setup.mjs "$@"
