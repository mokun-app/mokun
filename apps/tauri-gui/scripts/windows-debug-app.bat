@echo off
rem ---------------------------------------------------------------------------
rem Diagnostic 2/2: launch the installed app with stdout/stderr redirected,
rem wait 45s, then print the tails. This surfaces the native shell's real
rem connection error (and any [runtime]/[process]/[runtime-connection] lines).
rem
rem Override the install dir with MOKUN_INSTALL_DIR if the app is elsewhere.
rem ---------------------------------------------------------------------------
setlocal
if "%MOKUN_INSTALL_DIR%"=="" set "MOKUN_INSTALL_DIR=%LOCALAPPDATA%\Mokun"
set "APP=%MOKUN_INSTALL_DIR%\mokun-tauri.exe"
set "ERR=%TEMP%\mokun-app-stderr.txt"
set "OUT=%TEMP%\mokun-app-stdout.txt"

if not exist "%APP%" (
  echo [error] app not found at "%APP%"
  echo         set MOKUN_INSTALL_DIR if installed elsewhere.
  pause
  exit /b 1
)

echo [debug] app    : %APP%
echo [debug] stderr : %ERR%
echo [debug] launching and waiting 45s...
echo.

powershell -NoProfile -ExecutionPolicy Bypass -Command "& {$ErrorActionPreference='SilentlyContinue'; Remove-Item '%ERR%','%OUT%' -ErrorAction SilentlyContinue; $p=Start-Process -FilePath '%APP%' -RedirectStandardError '%ERR%' -RedirectStandardOutput '%OUT%' -PassThru; Write-Host ('[debug] launched pid ' + $p.Id); Start-Sleep -Seconds 45; Write-Host ('[debug] running=' + (-not $p.HasExited)); Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue; Write-Host ''; Write-Host '===== STDERR (tail 80) ====='; if (Test-Path '%ERR%') { Get-Content '%ERR%' -Tail 80 } else { Write-Host '(empty)' }; Write-Host ''; Write-Host '===== STDOUT (tail 20) ====='; if (Test-Path '%OUT%') { Get-Content '%OUT%' -Tail 20 } else { Write-Host '(empty)' }}"

echo.
echo [debug] full logs kept at:
echo         %ERR%
echo         %OUT%
pause
