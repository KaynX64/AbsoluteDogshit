@echo off
setlocal

:retry
pushd "%~dp0server" || goto retry_wait
call npm start && (
    popd
    exit /b 0
)
popd

:retry_wait
echo Server launch failed. Retrying in 20 seconds...
powershell.exe -NoLogo -NoProfile -Command "Start-Sleep -Seconds 20" || exit /b 1
goto retry
