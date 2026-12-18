@echo off
cd /d "%~dp0"
where node >nul 2>&1 || ( echo Install Node.js LTS from https://nodejs.org first. & pause & exit /b 1 )
call npm install --no-audit --no-fund || ( pause & exit /b 1 )
call npm run dist || ( pause & exit /b 1 )
echo.
echo Done! Your .exe files are in the "dist" folder.
start "" dist
pause
