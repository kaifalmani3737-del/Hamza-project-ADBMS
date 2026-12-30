@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Download the LTS version from https://nodejs.org and run this file again.
  pause
  exit /b
)
if not exist node_modules (
  echo Installing packages, please wait...
  call npm install
  if errorlevel 1 (
    echo npm install failed. Check your internet connection and Node.js version ^(22 or newer^).
    pause
    exit /b
  )
)
start "" http://localhost:3000
node server.js
pause
