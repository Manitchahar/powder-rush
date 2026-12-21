[CmdletBinding()]
param([switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$env:WRANGLER_HIDE_BANNER = 'true'
$version = 'wrangler@4.176.0'
$local = 'D:\Storage\Caches\npm\_npx\c943b712072b77c4\node_modules\.bin\wrangler.cmd'
function Invoke-Wrangler {
    if (Test-Path -LiteralPath $local) { & $local @args } else { npx.cmd --yes $version @args }
}
$game = Join-Path $PSScriptRoot 'index.html'
$project = 'powder-rush'
$stage = Join-Path $PSScriptRoot 'publish'
if (!(Test-Path -LiteralPath $stage)) { New-Item -ItemType Directory -Path $stage | Out-Null }
if ((Get-Item -LiteralPath $stage).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected publish directory link.' }
$unexpected = Get-ChildItem -LiteralPath $stage -Force | Where-Object { $_.Name -ne 'index.html' -or $_.PSIsContainer -or ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) }
if ($unexpected) { throw 'Unexpected files in publish directory.' }
Copy-Item -LiteralPath $game -Destination (Join-Path $stage 'index.html')
$hash = (Get-FileHash -LiteralPath $game).Hash
if ((Get-FileHash -LiteralPath (Join-Path $stage 'index.html')).Hash -ne $hash) { throw 'File verification failed.' }
if ($CheckOnly) { Write-Output 'Verified the standalone game. No upload requested.'; return }
$account = Invoke-Wrangler whoami
if ($LASTEXITCODE -ne 0 -or ($account -match 'not authenticated')) {
    Invoke-Wrangler login --use-keyring --scopes account:read user:read workers_scripts:write
    if ($LASTEXITCODE -ne 0) { throw 'Cloudflare sign-in did not finish.' }
}
$output = Invoke-Wrangler deploy --assets ./publish --name $project --compatibility-date 2026-01-01 | Tee-Object -Variable lines
$output
if ($LASTEXITCODE -ne 0) { throw 'Cloudflare upload failed.' }
$url = [regex]::Match(($lines -join ' '),'https://[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev').Value
if (!$url) { throw 'Deployment finished but Wrangler did not report a URL. Check the dashboard.' }
$client = New-Object System.Net.WebClient
try {
    for ($i=0; $i -lt 8; $i++) {
        try {
            $bytes = $client.DownloadData($url)
            $remote = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($bytes)).Replace('-','')
            if ($remote -eq $hash) { Write-Output "Verified the live game at $url"; return }
        } catch { Write-Verbose $_ }
        Start-Sleep -Seconds 3
    }
    throw "Uploaded but could not verify the live game at $url"
} finally { $client.Dispose() }
