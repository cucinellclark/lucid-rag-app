#!/bin/bash
# Start script for LDKB (LUCID Knowledge Base)
# Starts both the FastAPI backend and React frontend development servers

set -e  # Exit on error

# Color codes for output
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m' # No Color

echo -e "${BLUE}╔════════════════════════════════════════════════╗${NC}"
echo -e "${BLUE}║       LDKB - LUCID Knowledge Base (DEV)       ║${NC}"
echo -e "${BLUE}║              Starting Services                ║${NC}"
echo -e "${BLUE}╚════════════════════════════════════════════════╝${NC}"
echo ""

# Get the directory where this script is located
SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
cd "$SCRIPT_DIR"

# Ports for this checkout (WEB_PORT, API_PORT): see scripts/ports.sh
source scripts/ports.sh

# Create logs directory if it doesn't exist
mkdir -p logs

# Function to cleanup background processes on exit
cleanup() {
    echo -e "\n${YELLOW}Shutting down services...${NC}"
    if [ ! -z "$BACKEND_PID" ]; then
        echo -e "${YELLOW}Stopping FastAPI backend (PID: $BACKEND_PID)...${NC}"
        kill $BACKEND_PID 2>/dev/null || true
    fi
    if [ ! -z "$FRONTEND_PID" ]; then
        echo -e "${YELLOW}Stopping React frontend (PID: $FRONTEND_PID)...${NC}"
        kill $FRONTEND_PID 2>/dev/null || true
    fi
    echo -e "${GREEN}Services stopped.${NC}"
    exit 0
}

# Register cleanup function for script termination
trap cleanup SIGINT SIGTERM EXIT

# Check if Python is available
if ! command -v python &> /dev/null; then
    echo -e "${RED}Error: Python is not installed or not in PATH${NC}"
    exit 1
fi

# Check if npm is available
if ! command -v npm &> /dev/null; then
    echo -e "${RED}Error: npm is not installed or not in PATH${NC}"
    exit 1
fi

# Start FastAPI Backend (with reload for development)
echo -e "${BLUE}[1/2] Starting FastAPI Backend...${NC}"
echo -e "${YELLOW}Note: Using --reload mode. For faster startup, use start-prod.sh${NC}"
uv run uvicorn lucid_rag.app.main:app --reload --port "$API_PORT" --host 0.0.0.0 > logs/backend.log 2>&1 &
BACKEND_PID=$!
echo -e "${GREEN}✓ FastAPI backend started (PID: $BACKEND_PID)${NC}"
echo -e "  ${YELLOW}→${NC} Backend running at: http://localhost:${API_PORT}"
echo -e "  ${YELLOW}→${NC} API docs at: http://localhost:${API_PORT}/docs"
echo -e "  ${YELLOW}→${NC} Logs: logs/backend.log"
echo ""

# Wait a moment for backend to start
sleep 2

# Check if backend is running
if ! kill -0 $BACKEND_PID 2>/dev/null; then
    echo -e "${RED}Error: FastAPI backend failed to start${NC}"
    echo -e "${RED}Check logs/backend.log for details${NC}"
    tail -20 logs/backend.log
    exit 1
fi

# Start React Frontend
echo -e "${BLUE}[2/2] Starting React Frontend...${NC}"
cd frontend
npm run dev > ../logs/frontend.log 2>&1 &
FRONTEND_PID=$!
cd ..
echo -e "${GREEN}✓ React frontend started (PID: $FRONTEND_PID)${NC}"
echo -e "  ${YELLOW}→${NC} Frontend running at: http://localhost:${WEB_PORT}"
echo -e "  ${YELLOW}→${NC} Logs: logs/frontend.log"
echo ""

# Wait a moment for frontend to start
sleep 3

# Check if frontend is running
if ! kill -0 $FRONTEND_PID 2>/dev/null; then
    echo -e "${RED}Error: React frontend failed to start${NC}"
    echo -e "${RED}Check logs/frontend.log for details${NC}"
    tail -20 logs/frontend.log
    exit 1
fi

echo -e "${GREEN}╔════════════════════════════════════════════════╗${NC}"
echo -e "${GREEN}║          🚀 All Services Started! 🚀          ║${NC}"
echo -e "${GREEN}╚════════════════════════════════════════════════╝${NC}"
echo ""
echo -e "${BLUE}Access the application:${NC}"
echo -e "  ${GREEN}→${NC} Main App:  ${YELLOW}http://localhost:${WEB_PORT}${NC}"
echo -e "  ${GREEN}→${NC} API:       ${YELLOW}http://localhost:${API_PORT}${NC}"
echo -e "  ${GREEN}→${NC} API Docs:  ${YELLOW}http://localhost:${API_PORT}/docs${NC}"
echo ""
echo -e "${BLUE}Pages:${NC}"
echo -e "  ${GREEN}→${NC} Landing:   ${YELLOW}http://localhost:${WEB_PORT}/${NC}"
echo -e "  ${GREEN}→${NC} Documents: ${YELLOW}http://localhost:${WEB_PORT}/library${NC}"
echo -e "  ${GREEN}→${NC} Chat:      ${YELLOW}http://localhost:${WEB_PORT}/chat${NC}"
echo ""
echo -e "${YELLOW}Press Ctrl+C to stop all services${NC}"
echo ""

# Keep script running and tail logs
echo -e "${BLUE}Monitoring logs (Ctrl+C to stop)...${NC}"
echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
tail -f logs/backend.log logs/frontend.log
