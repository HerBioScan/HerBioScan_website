@echo off
REM set-network-private.bat - Mark this machine's active network connection(s)
REM as "Private" so teammates on the same LAN (and phones doing the QR-code
REM scan upload) can reach services bound to 0.0.0.0 here. Windows blocks most
REM inbound LAN traffic by default on a "Public" network profile.
REM
REM Applies to whatever is currently connected (Get-NetConnectionProfile) -
REM no need to know the adapter's name, which differs per machine.
REM
REM Usage: set-network-private.bat
REM
REM Requires admin rights - this window will relaunch itself elevated if needed.

net session >nul 2>&1
if %errorlevel% neq 0 (
    echo Requesting administrator privileges...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

echo Current network profiles:
powershell -NoProfile -Command "Get-NetConnectionProfile"

echo.
echo Setting all connected networks to Private...
powershell -NoProfile -Command "Get-NetConnectionProfile | Set-NetConnectionProfile -NetworkCategory Private"

echo.
echo Done.
pause
