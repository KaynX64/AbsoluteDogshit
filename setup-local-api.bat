@echo off
setlocal DisableDelayedExpansion
powershell.exe -NoLogo -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0server\scripts\setup-local-api.ps1" %*
exit /b %ERRORLEVEL%
