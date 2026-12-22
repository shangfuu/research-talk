#!/usr/bin/env bash
# research-talk dependencies: puppeteer-core + a headless Chrome (node), python-pptx + lxml + Pillow (python).
# Idempotent; installs into ~/.cache/research-talk. Reuses Hyperframes' cached chrome-headless-shell when present.
set -euo pipefail
DIR="$HOME/.cache/research-talk"
mkdir -p "$DIR"
if ! node -e "require('$DIR/node_modules/puppeteer-core')" 2>/dev/null; then
  echo "· installing puppeteer-core into $DIR"
  (cd "$DIR" && [ -f package.json ] || echo '{"private":true}' > "$DIR/package.json"; npm install --silent --prefix "$DIR" puppeteer-core@24 >/dev/null)
fi
if [ -z "${CHROME:-}" ] && ! { find "$HOME/.cache/hyperframes/chrome" "$DIR/chrome" "$HOME/.cache/puppeteer" -name chrome-headless-shell -type f 2>/dev/null || true; } | grep -q .; then
  echo "· downloading chrome-headless-shell into $DIR/chrome"
  npx --yes @puppeteer/browsers install chrome-headless-shell@stable --path "$DIR/chrome" >/dev/null
fi
PY=${PYTHON:-python3}
if ! $PY -c "import pptx, lxml, PIL" 2>/dev/null; then
  echo "· installing python-pptx lxml Pillow (user site)"
  $PY -m pip install --user --quiet python-pptx lxml Pillow
fi
echo "research-talk ready"
