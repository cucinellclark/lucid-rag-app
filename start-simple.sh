#!/bin/bash
# Simple start script for LDKB - runs both services in background
# Use this if you want to start and detach

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
cd "$SCRIPT_DIR"

echo "Starting LDKB (DEV) services in background..."

# Create logs directory
mkdir -p logs

# Start backend (without reload for faster startup)
echo "Starting FastAPI backend on port 8040..."
uv run uvicorn lucid_rag.app.main:app --port 8040 --host 0.0.0.0 > logs/backend.log 2>&1 &
BACKEND_PID=$!
echo "Backend started (PID: $BACKEND_PID)"

# Start frontend
echo "Starting React frontend on port 8080..."
cd frontend
npm run dev > ../logs/frontend.log 2>&1 &
FRONTEND_PID=$!
cd ..
echo "Frontend started (PID: $FRONTEND_PID)"

# Save PIDs for stop script
echo $BACKEND_PID > logs/backend.pid
echo $FRONTEND_PID > logs/frontend.pid

echo ""
echo "✓ LDKB (DEV) started successfully!"
echo ""
echo "Access at: http://localhost:8080"
echo "API docs:  http://localhost:8040/docs"
echo ""
echo "To stop: ./stop.sh"
echo "View logs: tail -f logs/backend.log logs/frontend.log"
