# Start the local Machbase Neo test server for the Earthquake Locator.
# - Uses its own data folder (does not touch other Neo data).
# - Listens on 127.0.0.1 only. HTTP token auth is off for this local test server.
# - Uses new socket file names at each start, because Windows keeps old socket files.
param(
    [string]$Neo = "$env:USERPROFILE\Downloads\machbase-neo-v8.7.3-windows-amd64\machbase-neo-v8.7.3-windows-amd64\machbase-neo.exe",
    [string]$Data = "$env:USERPROFILE\Documents\GitHub\machbase-earthquake-db",
    # The app is served at http://127.0.0.1:5654/public/earthquake/
    [string]$App = (Resolve-Path "$PSScriptRoot\..\22 App").Path
)
$stamp = Get-Date -Format "yyyyMMddHHmmss"
$sock = Join-Path $Data "sock"
New-Item -ItemType Directory -Force $sock | Out-Null
Get-ChildItem $sock -Filter *.sock -ErrorAction SilentlyContinue | ForEach-Object { try { $_.Delete() } catch {} }
& $Neo serve `
    --data $Data `
    --log-filename (Join-Path $Data "neo.log") `
    --file $App `
    --http-enable-token-auth false `
    --mqtt-listen-sock (Join-Path $sock "mqtt-$stamp.sock") `
    --http-listen-sock (Join-Path $sock "http-$stamp.sock") `
    --grpc-listen-sock (Join-Path $sock "grpc-$stamp.sock")
