#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_PID=""
FRONTEND_PID=""

cleanup() {
  echo ""
  echo "Stopping GoldenHour AI services..."
  if [[ -n "$BACKEND_PID" ]] && kill -0 "$BACKEND_PID" 2>/dev/null; then
    kill "$BACKEND_PID" 2>/dev/null || true
  fi
  if [[ -n "$FRONTEND_PID" ]] && kill -0 "$FRONTEND_PID" 2>/dev/null; then
    kill "$FRONTEND_PID" 2>/dev/null || true
  fi
}

trap cleanup EXIT INT TERM

if [[ ! -d "$ROOT_DIR/.venv" ]]; then
  echo "Creating Python virtual environment..."
  if command -v uv >/dev/null 2>&1; then
    uv venv "$ROOT_DIR/.venv"
    uv pip install --python "$ROOT_DIR/.venv/bin/python" -r "$ROOT_DIR/backend/requirements.txt"
  else
    python3 -m venv "$ROOT_DIR/.venv"
    "$ROOT_DIR/.venv/bin/pip" install -r "$ROOT_DIR/backend/requirements.txt"
  fi
fi

if [[ ! -d "$ROOT_DIR/frontend/node_modules" ]]; then
  echo "Installing frontend dependencies..."
  (cd "$ROOT_DIR/frontend" && npm install)
fi

echo "Starting FastAPI backend on http://127.0.0.1:8000"
(cd "$ROOT_DIR" && .venv/bin/uvicorn backend.main:app --host 127.0.0.1 --port 8000) &
BACKEND_PID=$!

echo "Starting Vite frontend on http://127.0.0.1:5173"
(cd "$ROOT_DIR/frontend" && npm run dev -- --host 127.0.0.1 --port 5173) &
FRONTEND_PID=$!

echo ""
echo "GoldenHour AI is running"
echo "  Frontend: http://127.0.0.1:5173"
echo "  API Docs: http://127.0.0.1:8000/docs"
echo "Press Ctrl+C to stop both services"
wait
