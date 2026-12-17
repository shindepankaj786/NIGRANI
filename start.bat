@echo off
REM NIGRANI - start on Windows: double-click start.bat (first run installs everything; needs Python 3.10+ and Node 18+)
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo Setting up Python ^(first run only^)...
  python -m venv .venv || py -3 -m venv .venv
  ".venv\Scripts\python.exe" -m pip install -q --upgrade pip
  ".venv\Scripts\python.exe" -m pip install -q -r requirements.txt
)
if not exist node_modules call npm ci --no-audit --no-fund
call npm run build
echo.
echo NIGRANI is starting: open http://localhost:5000
echo.
call npm start
