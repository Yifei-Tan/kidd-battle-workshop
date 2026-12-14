@echo off
cd /d "%~dp0"
if not exist node_modules\tsx\dist\cli.mjs call npm ci
if errorlevel 1 goto failed
call npm run build
if errorlevel 1 goto failed
call npm start
:failed
pause
