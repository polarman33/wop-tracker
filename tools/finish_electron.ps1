# Finishes the Electron install when npm couldn't unzip it by itself (happens with very new Node versions).
# run_dev.bat calls this only when node_modules\electron\path.txt is missing.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$el = Join-Path $root "node_modules\electron"
$v = (Get-Content (Join-Path $el "package.json") -Raw | ConvertFrom-Json).version
$name = "electron-v$v-win32-x64.zip"
& node (Join-Path $el "install.js") 2>$null | Out-Null       # makes sure the download is in the cache
$zip = Get-ChildItem (Join-Path $env:LOCALAPPDATA "electron\Cache") -Recurse -Filter $name -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $zip) { Write-Host "Couldn't find $name in the Electron download cache."; exit 1 }
$dist = Join-Path $el "dist"
if (Test-Path $dist) { Remove-Item -Recurse -Force $dist }
Expand-Archive -Path $zip.FullName -DestinationPath $dist -Force
Set-Content -Path (Join-Path $el "path.txt") -Value "electron.exe" -NoNewline -Encoding ascii
Write-Host "Electron $v is ready."
