@echo off
setlocal
pushd "%~dp0" || exit /b 1
where.exe node >nul 2>&1
if errorlevel 1 (
  echo Node.js 22.13 or later is required.
  goto failed
)

echo The Last Slot
echo Play: http://127.0.0.1:8000/
echo Studio: http://127.0.0.1:8000/ops
echo Keep this window open while using the app. Ctrl+C stops it.

if /I "%~1"=="--ai" (
  powershell.exe -NoLogo -NoProfile -Command "$ErrorActionPreference = 'Stop'; if (-not ($env:O4_AI_KEY -or $env:DASHSCOPE_API_KEY)) { $secret = Read-Host 'Bailian API Key' -AsSecureString; $env:O4_AI_KEY = [Net.NetworkCredential]::new('', $secret).Password; if (-not $env:O4_AI_KEY) { exit 1 } }; if (-not (Test-Path -LiteralPath 'node_modules\undici\package.json')) { npm.cmd ci --no-audit --no-fund; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } }; $env:O4_AI_PROVIDER = 'compatible'; node server.mjs; exit $LASTEXITCODE"
) else (
  node server.mjs
)

if errorlevel 1 goto failed
popd
exit /b 0

:failed
echo The service did not start or exited with an error.
pause
popd
exit /b 1
