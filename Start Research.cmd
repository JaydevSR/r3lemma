@echo off
setlocal
cd /d "%~dp0"
where.exe node.exe >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 22 or later to run the research workspace.
  pause
  exit /b 1
)
if not exist "dist\index.html" (
  if not exist "node_modules\vite" (
    call npm.cmd ci
    if errorlevel 1 goto failed
  )
  call npm.cmd run build
  if errorlevel 1 goto failed
)
node.exe server/index.mjs --open
if errorlevel 1 goto failed
exit /b 0
:failed
echo Could not start the workspace. Check the message above.
pause
exit /b 1
