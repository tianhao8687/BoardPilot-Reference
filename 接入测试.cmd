@echo off
setlocal
pushd "%~dp0"
if not defined BOARDPILOT_PORT set "BOARDPILOT_PORT=7426"
if not defined BOARDPILOT_DATA set "BOARDPILOT_DATA=%CD%\data-v06"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo BoardPilot needs Node.js 24 or later. See README.md.
  pause
  exit /b 1
)
if not exist "lab\runs" mkdir "lab\runs"
set "TEMP=%CD%\lab\runs"
set "TMP=%TEMP%"
if not exist "node_modules\fflate\package.json" (
  echo Restoring locked dependencies from package-lock.json ...
  call npm ci --ignore-scripts --no-fund --no-audit
  if errorlevel 1 goto fail
)
call npm run build
if errorlevel 1 goto fail
node scripts\launch.mjs --test-codex
if errorlevel 1 goto fail
popd
exit /b 0
:fail
echo Launch failed. Check Node version, dependencies or port 7426. See README.md.
pause
popd
exit /b 1
