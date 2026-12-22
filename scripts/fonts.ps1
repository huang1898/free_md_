param([string]$Archive="")
$ErrorActionPreference='Stop'
$dest=Join-Path (Split-Path -Parent $PSScriptRoot) 'web\vendor\open-sans'
[void][IO.Directory]::CreateDirectory($dest)
if (!$Archive) {
    $Archive=Join-Path $env:TEMP ('open-sans-'+[guid]::NewGuid().ToString('N')+'.tgz')
    Invoke-WebRequest -UseBasicParsing -Uri 'https://registry.npmjs.org/@fontsource/open-sans/-/open-sans-5.3.1.tgz' -OutFile $Archive
}
$hash=[Convert]::ToBase64String([Security.Cryptography.SHA512]::Create().ComputeHash([IO.File]::ReadAllBytes($Archive)))
if ($hash -ne 'wlDkPKQM9qrD98W/7UfeAMv3fBcBX8WZo+EqhFK4ePRCvEAe1LELSz6KJ1UQYa44x9fTXMBOolQZ8lsGx4Q5Rw==') {throw 'Unexpected font package'}
tar.exe -xf $Archive -C $dest --strip-components 1 package/LICENSE
if ($LASTEXITCODE) {throw 'Missing font license'}
tar.exe -xf $Archive -C $dest --strip-components 2 package/files/open-sans-latin-400-normal.woff2 package/files/open-sans-latin-700-normal.woff2
if ($LASTEXITCODE) {throw 'Missing fonts'}
