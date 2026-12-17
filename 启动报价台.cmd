@echo off
setlocal
pushd "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
 echo Node.js 24 required. See README.md.
 pause
 exit /b 1
)
node scripts\quote-desk.mjs
if errorlevel 1 pause
popd
endlocal
