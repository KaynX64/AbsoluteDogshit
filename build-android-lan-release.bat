@echo off
setlocal DisableDelayedExpansion

rem Change this address to the developer server's IP.
set "DEV_IP=100.82.14.107"

powershell.exe -NoLogo -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0mobile\build-android-lan-release.ps1" -DevIp "%DEV_IP%"
set "BUILD_EXIT_CODE=%ERRORLEVEL%"

if not "%BUILD_EXIT_CODE%"=="0" echo Android release build failed with exit code %BUILD_EXIT_CODE%.
echo.
pause
exit /b %BUILD_EXIT_CODE%
