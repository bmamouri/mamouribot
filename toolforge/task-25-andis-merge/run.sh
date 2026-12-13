#!/bin/bash
# Toolforge tool: mamouribot   (the only tool; see docs/TOOLFORGE.md)
# وظیفهٔ ۲۵ — ادغام مقاله‌های اندیس در فهرست اندیس‌های معدنی هر استان.
#
# `node ../mamouribot.mjs` resolves against THIS directory, i.e. the tool home: the bundle
# is shared by every task and is not copied in here. See
# lessons/scripts-and-batch/toolforge-deploy-path-must-match-run-sh.md.
#
# TARGET_PROVINCE picks one province; left unset, the task works the first province that
# still has articles to merge and stops there. The job relies on that, so the provinces are
# worked in the order of PROVINCES in andis-merge.ts — smallest first — without the Persian
# province name ever passing through a job command, where the two shells mangle it.
set -euo pipefail
cd "$(dirname "$0")"

export BOT_STATE_DIR="${BOT_STATE_DIR:-$HOME/state}"
export BOT_GATES_PY="${BOT_GATES_PY:-$HOME/gates.py}"
mkdir -p "$BOT_STATE_DIR" logs

if [ ! -f .env ] && [ -z "${WIKIPEDIA_BOT_USERNAME:-}" ]; then
  echo "no credentials: expected ./.env (chmod 600) or WIKIPEDIA_BOT_* envvars" >&2
  exit 1
fi

exec node ../mamouribot.mjs andis-merge "$@"
