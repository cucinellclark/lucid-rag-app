#!/bin/bash
# Stop script for LDKB (LUCID Knowledge Base)
# Stops both the FastAPI backend and React frontend development servers

# Color codes
YELLOW='\033[1;33m'
GREEN='\033[0;32m'
NC='\033[0m'

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
cd "$SCRIPT_DIR"

echo -e "${YELLOW}Stopping LDKB services...${NC}"

# Try to stop from PID files first
if [ -f "logs/backend.pid" ]; then
    BACKEND_PID=$(cat logs/backend.pid)
    if kill -0 $BACKEND_PID 2>/dev/null; then
        echo -e "${YELLOW}Stopping FastAPI backend (PID: $BACKEND_PID)...${NC}"
        kill $BACKEND_PID
        echo -e "${GREEN}✓ Backend stopped${NC}"
    fi
    rm -f logs/backend.pid
fi

if [ -f "logs/frontend.pid" ]; then
    FRONTEND_PID=$(cat logs/frontend.pid)
    if kill -0 $FRONTEND_PID 2>/dev/null; then
        echo -e "${YELLOW}Stopping React frontend (PID: $FRONTEND_PID)...${NC}"
        kill $FRONTEND_PID
        echo -e "${GREEN}✓ Frontend stopped${NC}"
    fi
    rm -f logs/frontend.pid
fi

# Fallback: stop by port
BACKEND_PIDS=$(lsof -ti:8000 2>/dev/null)
if [ ! -z "$BACKEND_PIDS" ]; then
    echo -e "${YELLOW}Stopping FastAPI backend on port 8000...${NC}"
    kill -9 $BACKEND_PIDS
    echo -e "${GREEN}✓ Backend stopped${NC}"
fi

FRONTEND_PIDS=$(lsof -ti:12001 2>/dev/null)
if [ ! -z "$FRONTEND_PIDS" ]; then
    echo -e "${YELLOW}Stopping React frontend on port 12001...${NC}"
    kill -9 $FRONTEND_PIDS
    echo -e "${GREEN}✓ Frontend stopped${NC}"
fi

echo -e "${GREEN}All services stopped.${NC}"
