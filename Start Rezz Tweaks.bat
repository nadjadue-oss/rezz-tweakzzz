@echo off
setlocal
cd /d "%~dp0"

:: Re-launch as Administrator (most tweaks need it)
net session >nul 2>&1
if %errorlevel% neq 0 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

where node >nul 2>&1
if %errorlevel% neq 0 (
  echo Node.js is required. Install the LTS version from https://nodejs.org then run this again.
  pause
  exit /b 1
)

if not exist node_modules\electron (
  echo First run: installing Electron, this takes a minute...
  call npm install --no-audit --no-fund
  if errorlevel 1 ( echo Install failed. & pause & exit /b 1 )
)

start "" /b cmd /c "npm start"
exit /b
