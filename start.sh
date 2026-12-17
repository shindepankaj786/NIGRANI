#!/usr/bin/env bash
# NIGRANI - start on macOS or Linux:  ./start.sh   (first run installs everything; needs Python 3.10+ and Node 18+)
set -e
cd "$(dirname "$0")"
PY=$(command -v python3.11 || command -v python3)
if [ ! -x .venv/bin/python ]; then
  echo "Setting up Python (first run only)..."
  "$PY" -m venv .venv
  .venv/bin/pip install -q --upgrade pip
  .venv/bin/pip install -q -r requirements.txt
fi
[ -d node_modules ] || npm ci --no-audit --no-fund
npm run build
PORT_SHOWN=${PORT:-$([ "$(uname)" = "Darwin" ] && echo 5050 || echo 5000)}
echo ""
echo "NIGRANI is starting: open http://localhost:$PORT_SHOWN"
echo ""
npm start
