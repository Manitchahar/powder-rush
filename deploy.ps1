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
$project = 'powder-rush'
$stage = Join-Path $PSScriptRoot 'publish'
if (!(Test-Path -LiteralPath $stage)) { throw 'Missing publish directory. Run node build.mjs first.' }
if ((Get-Item -LiteralPath $stage).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected publish directory link.' }
$top = Get-ChildItem -LiteralPath $stage -Force
foreach ($item in $top) {
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Unexpected symlink in publish: $($item.Name)" }
    if ($item.PSIsContainer) {
        if ($item.Name -ne 'assets') { throw "Unexpected directory in publish: $($item.Name)" }
        $nested = Get-ChildItem -LiteralPath $item.FullName -Force -Recurse
        foreach ($sub in $nested) {
            if ($sub.PSIsContainer -or ($sub.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
                throw "Unexpected entry in publish/assets: $($sub.FullName)"
            }
        }
    } elseif ($item.Name -notin @('index.html', '_headers')) {
        throw "Unexpected file in publish: $($item.Name)"
    }
}
$entry = Join-Path $stage 'index.html'
$headers = Join-Path $stage '_headers'
$assets = Join-Path $stage 'assets'
if (!(Test-Path -LiteralPath $entry) -or !(Test-Path -LiteralPath $headers) -or !(Test-Path -LiteralPath $assets)) {
    throw 'Incomplete publish directory. Run node build.mjs first.'
}
$hash = (Get-FileHash -LiteralPath $entry).Hash
if ($CheckOnly) { Write-Output "Verified publish bundle ($hash). No upload requested."; return }
$account = Invoke-Wrangler whoami
if ($LASTEXITCODE -ne 0 -or ($account -match 'not authenticated')) {
    Invoke-Wrangler login --use-keyring --scopes account:read user:read workers_scripts:write
    if ($LASTEXITCODE -ne 0) { throw 'Cloudflare sign-in did not finish.' }
}
$output = Invoke-Wrangler deploy --assets ./publish --name $project --compatibility-date 2026-01-01 | Tee-Object -Variable lines
$output
if ($LASTEXITCODE -ne 0) { throw 'Cloudflare upload failed.' }
$text = $lines -join ' '
$url = [regex]::Match($text,'https://[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev').Value
if (!$url) { throw 'Deployment finished but Wrangler did not report a URL. Check the dashboard.' }
$client = New-Object System.Net.WebClient
try {
    for ($i=0; $i -lt 8; $i++) {
        try {
            $bytes = $client.DownloadData($url)
            $remote = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($bytes)).Replace('-','')
            if ($remote -eq $hash) { Write-Output "Verified the live game at $url (SHA-256: $remote)"; return }
        } catch { Write-Verbose $_ }
        Start-Sleep -Seconds 3
    }
    throw "Uploaded but could not verify the live game at $url"
} finally { $client.Dispose() }
