#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_FILE="$ROOT_DIR/goldenhour-ai-submission.zip"

rm -f "$OUT_FILE"

cd "$ROOT_DIR"
zip -r "$OUT_FILE" . \
  -x "node_modules/*" \
  -x "*/node_modules/*" \
  -x ".venv/*" \
  -x "*/.venv/*" \
  -x "__pycache__/*" \
  -x "*/__pycache__/*" \
  -x ".git/*" \
  -x "*/.git/*" \
  -x "dist/*" \
  -x "*/dist/*" \
  -x "*.pyc" \
  -x "*.pyo" \
  -x ".DS_Store" \
  -x "*/.DS_Store" \
  -x "*.log" \
  -x "*.zip" \
  -x "*.tsbuildinfo" \
  -x "*/*.tsbuildinfo" \
  -x ".env" \
  -x "*/.env" \
  -x ".env.local" \
  -x "*/.env.local" \
  -x ".env.production" \
  -x "*/.env.production"

echo "Created submission archive: $OUT_FILE"
ls -lh "$OUT_FILE"
