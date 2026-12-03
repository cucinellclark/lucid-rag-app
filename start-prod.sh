#!/bin/bash
# Production start script for LDKB
# Builds the frontend, then serves everything through a single uvicorn process.

set -e

GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
cd "$SCRIPT_DIR"

# Serves the built site and the API on one port: WEB_PORT (see scripts/ports.sh).
# PORT=9000 ./start-prod.sh still overrides it for a one-off run.
source scripts/ports.sh
PORT="${PORT:-$WEB_PORT}"

mkdir -p logs

echo -e "${BLUE}╔════════════════════════════════════════════════╗${NC}"
echo -e "${BLUE}║     LDKB - LUCID Knowledge Base (Production)  ║${NC}"
echo -e "${BLUE}╚════════════════════════════════════════════════╝${NC}"
echo ""

# ── Step 1: Build frontend ────────────────────────────────────────────
echo -e "${BLUE}[1/2] Building frontend...${NC}"
cd frontend
npm run build > ../logs/build.log 2>&1
BUILD_EXIT=$?
cd ..

if [ $BUILD_EXIT -ne 0 ]; then
    echo -e "${RED}Frontend build failed. Check logs/build.log${NC}"
    tail -20 logs/build.log
    exit 1
fi
echo -e "${GREEN}  Frontend built successfully (frontend/dist/)${NC}"
echo ""

# ── Step 2: Start uvicorn ─────────────────────────────────────────────
echo -e "${BLUE}[2/2] Starting uvicorn on port ${PORT}...${NC}"
uv run uvicorn lucid_rag.app.main:app --port "$PORT" --host 0.0.0.0 2>&1 | tee logs/backend.log
