@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 22 or 24 from https://nodejs.org then open this file again.
  pause
  exit /b 1
)
if not exist "node_modules\tsx\dist\cli.mjs" goto install
if not exist "node_modules\vite\bin\vite.js" goto install
goto launch
:install
  echo Installing locked dependencies. Internet is needed for this step.
  call npm ci
  if errorlevel 1 (
    echo Installation failed. See README.md troubleshooting.
    pause
    exit /b 1
  )
:launch
node scripts\launch-local.cjs all %*
if errorlevel 1 pause
