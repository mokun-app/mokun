@echo off
rem ---------------------------------------------------------------------------
rem Diagnostic 1/2: run the bundled runtime backend DIRECTLY (no Tauri shell).
rem
rem This reproduces exactly what the shell spawns, using the same workspace the
rem app currently passes (/tmp/mokun-ws). If this prints the JSON ready line,
rem the backend is fine and the shell/handshake is the problem. If it hangs or
rem errors, the backend/workspace is the problem.
rem
rem Ctrl+C to stop it once it is serving.
rem Override the install dir with MOKUN_INSTALL_DIR if the app is elsewhere.
rem ---------------------------------------------------------------------------
setlocal
if "%MOKUN_INSTALL_DIR%"=="" set "MOKUN_INSTALL_DIR=%LOCALAPPDATA%\Mokun"
set "RUNTIME=%MOKUN_INSTALL_DIR%\runtime"

rem Same placeholder workspace the app currently sends (App.tsx default).
set "WS=%MOKUN_DEBUG_WORKSPACE%"
if "%WS%"=="" set "WS=/tmp/mokun-ws"

if not exist "%RUNTIME%\node.exe" (
  echo [error] bundled runtime not found at "%RUNTIME%\node.exe"
  echo         set MOKUN_INSTALL_DIR if the app is installed elsewhere.
  pause
  exit /b 1
)

echo [debug] runtime   : %RUNTIME%
echo [debug] workspace : %WS%
echo [debug] waiting for a line like  {"port":...}
echo.
cd /d "%RUNTIME%"
"%RUNTIME%\node.exe" "%RUNTIME%\host-dist\bin.js" gui run --workspace "%WS%" --port 0

echo.
echo [debug] backend exited with code %ERRORLEVEL%
pause
