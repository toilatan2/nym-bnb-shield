@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo === Do dac va tao bao cao dinh tuyen (mat 10-30 phut) ===
call npm run report
echo.
echo Bao cao nam trong thu muc out\ (mo ROUTING_REPORT.html bang trinh duyet).
pause
