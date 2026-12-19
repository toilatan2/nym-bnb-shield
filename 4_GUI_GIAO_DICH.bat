@echo off
chcp 65001 >nul
cd /d "%~dp0"
set /p TO=Dan dia chi vi nhan (0x...) roi Enter: 
call npm run send -- --to %TO% --amount 0.001
echo.
pause
