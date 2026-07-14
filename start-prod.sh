#!/bin/bash
# Production start script for LDKB - no reload, faster startup

set -e

GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
NC='\033[0m'

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
cd "$SCRIPT_DIR"

mkdir -p logs

cleanup() {
    echo -e "\n${YELLOW}Shutting down services...${NC}"
    if [ ! -z "$BACKEND_PID" ]; then
        kill $BACKEND_PID 2>/dev/null || true
    fi
    if [ ! -z "$FRONTEND_PID" ]; then
        kill $FRONTEND_PID 2>/dev/null || true
    fi
    exit 0
}

trap cleanup SIGINT SIGTERM EXIT

echo -e "${BLUE}Starting LDKB (Production Mode)${NC}"
echo ""

# Start backend WITHOUT reload for faster startup
echo -e "${BLUE}[1/2] Starting FastAPI Backend (no-reload)...${NC}"
uv run uvicorn lucid_rag.app.main:app --port 8000 --host 0.0.0.0 > logs/backend.log 2>&1 &
BACKEND_PID=$!
echo -e "${GREEN}✓ Backend started (PID: $BACKEND_PID)${NC}"

sleep 3

# Check if backend started successfully
if ! kill -0 $BACKEND_PID 2>/dev/null; then
    echo -e "${YELLOW}Backend may have failed, checking logs...${NC}"
    tail -20 logs/backend.log
fi

# Start frontend
echo -e "${BLUE}[2/2] Starting React Frontend...${NC}"
cd frontend
npm run dev > ../logs/frontend.log 2>&1 &
FRONTEND_PID=$!
cd ..
echo -e "${GREEN}✓ Frontend started (PID: $FRONTEND_PID)${NC}"

sleep 2

echo ""
echo -e "${GREEN}✓ LDKB Started!${NC}"
echo ""
echo -e "Access at: ${YELLOW}http://localhost:12001${NC}"
echo -e "API:       ${YELLOW}http://localhost:8000${NC}"
echo ""
echo -e "${YELLOW}Press Ctrl+C to stop${NC}"
echo ""

tail -f logs/backend.log logs/frontend.log
