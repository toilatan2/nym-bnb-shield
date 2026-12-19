@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo === Kiem tra Node.js ===
node --version
if errorlevel 1 (
  echo Chua co Node.js. Hay cai Node.js 22 tro len tu https://nodejs.org roi chay lai file nay.
  pause
  exit /b 1
)
echo === Cai thu vien (mat vai phut) ===
call npm install
echo === Chay kiem tra ket noi Nym (co the mat 1-3 phut) ===
call npm run doctor
echo.
pause
