# LDKB Quick Start Guide

## 🚀 Start the Application

```bash
cd /home/ac.cucinell/LUCID/WebApp/lucid-rag-app

# Option 1: Production mode (recommended - fast startup, no reload)
./start-prod.sh

# Option 2: Simple background mode (no reload)
./start-simple.sh

# Option 3: Development mode with auto-reload (slower startup)
./start.sh
```

**Recommended:** Use `./start-prod.sh` for normal usage - it starts fastest and shows logs.

## 🌐 Access the Application

Open your browser and go to:

**http://localhost:12001**

### Available Pages

- **/** - Landing page (choose Documents or RAG)
- **/documents** - Browse 29 documents in 3 categories
- **/chat** - Chat with the LUCID assistant (`/rag` redirects here)

## 🛑 Stop the Application

```bash
./stop.sh
```

Or if running in interactive mode, press `Ctrl+C`

## 📊 Check Status

```bash
# Backend health check
curl http://localhost:8000/api/health

# View logs
tail -f logs/backend.log
tail -f logs/frontend.log

# Check running processes
lsof -ti:8000   # Backend
lsof -ti:12001  # Frontend
```

## 📁 Document Categories

### Scientific Papers (8)
Research papers on radiation biology and gene expression (Papers 83-90)

### Program Reports (10)
LUCID program status reports and campaign summaries (Reports 91-94)

### Open Problems (11)
KUKLA-10 overview + LUCID problem tutorials P01-P07

## 🔧 Troubleshooting

### Port Already in Use
```bash
./stop.sh
# Then start again
./start.sh
```

### Backend Won't Start
```bash
# Check Python is available
python --version

# Check from project root
cd /home/ac.cucinell/LUCID/WebApp/lucid-rag-app
python -m uvicorn lucid_rag.app.main:app --reload --port 8000
```

### Frontend Won't Start
```bash
cd frontend
npm install
npm run dev
```

### Check Logs
```bash
# View backend logs
cat logs/backend.log

# View frontend logs
cat logs/frontend.log

# Follow logs in real-time
tail -f logs/*.log
```

## 📚 More Information

- Full documentation: [README.md](README.md)
- Implementation details: [../IMPLEMENTATION_SUMMARY.md](../IMPLEMENTATION_SUMMARY.md)
- API documentation: http://localhost:8000/docs (when running)

## 💡 Quick Commands

```bash
# Start everything
./start.sh

# Stop everything
./stop.sh

# View all logs
tail -f logs/*.log

# Rebuild frontend
cd frontend && npm run build

# Test backend
curl http://localhost:8000/api/health
curl http://localhost:8000/api/documents
```

## 🎯 First Time Setup

If this is your first time running:

```bash
# 1. Install frontend dependencies
cd frontend
npm install
cd ..

# 2. Start the application
./start.sh
```

That's it! The backend dependencies should already be installed via uv/pip.

---

**Need help?** Check the logs or see the full README.md for detailed troubleshooting.
