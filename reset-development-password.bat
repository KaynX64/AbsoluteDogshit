@echo off
setlocal DisableDelayedExpansion
powershell.exe -NoLogo -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0server\scripts\reset-development-password.ps1" %*
exit /b %ERRORLEVEL%
