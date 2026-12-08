@echo off
setlocal DisableDelayedExpansion
powershell.exe -NoLogo -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0seed-massive.ps1"
set "SEED_EXIT_CODE=%ERRORLEVEL%"
if not "%SEED_EXIT_CODE%"=="0" (
    echo.
    echo Massive seed failed with exit code %SEED_EXIT_CODE%. Check the error above.
    pause
)
exit /b %SEED_EXIT_CODE%
