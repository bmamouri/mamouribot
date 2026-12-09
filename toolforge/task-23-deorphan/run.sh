#!/bin/bash
# Toolforge tool: mamouribot   (the only tool; see docs/TOOLFORGE.md)
# وظیفهٔ ۲۳ — پیوند دادن به مقاله‌های یتیم و برداشتن الگوی یتیم کهنه.
#
# NOT APPROVED YET. Nothing here is loaded on Toolforge until the request
# «ویکی‌پدیا:سیاست ربات‌رانی/درخواست مجوز/MamouriBot/وظیفه ۲۳» is approved.
#
# The replica is read directly (~/replica.my.cnf); the orphan list is cached in
# $BOT_STATE_DIR/deorphan.orphans.json for DEORPHAN_CACHE_HOURS, so a rerun the same day
# does not repeat the two-minute query.
set -euo pipefail
cd "$(dirname "$0")"

export BOT_STATE_DIR="${BOT_STATE_DIR:-$HOME/state}"
export BOT_GATES_PY="${BOT_GATES_PY:-$HOME/gates.py}"
mkdir -p "$BOT_STATE_DIR" logs

if [ ! -f .env ] && [ -z "${WIKIPEDIA_BOT_USERNAME:-}" ]; then
  echo "no credentials: expected ./.env (chmod 600) or WIKIPEDIA_BOT_* envvars" >&2
  exit 1
fi

exec node ../mamouribot.mjs deorphan "$@"
