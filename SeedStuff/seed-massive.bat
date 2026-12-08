@echo off
setlocal DisableDelayedExpansion
powershell.exe -NoLogo -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0seed-massive.ps1"
exit /b %ERRORLEVEL%
