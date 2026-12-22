@echo off
REM Starts Sync Music on this computer: the server (port 4000) and the app (port 5173).
REM Double-click this file. Close the two windows it opens to stop.
cd /d "%~dp0"

where node >nul 2>nul || (echo Node.js is not installed. Get the LTS version from https://nodejs.org and run this again. & pause & exit /b 1)

if not exist server\.env copy server\.env.example server\.env >nul
if not exist client\.env copy client\.env.example client\.env >nul

if not exist server\node_modules (echo Installing server packages... & pushd server & call npm install & popd)
if not exist client\node_modules (echo Installing app packages... & pushd client & call npm install & popd)

start "Sync Music server" /D "%~dp0server" cmd /k npm run dev
start "Sync Music app" /D "%~dp0client" cmd /k npm run dev

timeout /t 5 >nul
start http://localhost:5173
echo Sync Music is starting. Open http://localhost:5173 on this computer.
echo On a phone on the same Wi-Fi, use the "Network" address shown in the app window.
pause
