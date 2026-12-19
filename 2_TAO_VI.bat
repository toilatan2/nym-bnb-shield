@echo off
chcp 65001 >nul
cd /d "%~dp0"
call npm run wallet
echo.
echo Hay copy dia chi o tren, vao trang faucet BSC testnet de nhan tBNB mien phi.
pause
