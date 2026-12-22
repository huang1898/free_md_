param([Parameter(Mandatory)][string]$Fixture,[string]$Archive)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$dir=Join-Path $env:TEMP ('freemd-protocol-'+[guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($dir)
$bin=Join-Path $dir 'bin'
$copy=Join-Path $dir 'fixture.md'
$hash=(Get-FileHash -LiteralPath $Fixture).Hash
Copy-Item -LiteralPath $Fixture -Destination $copy
if ($Archive) { Expand-Archive -LiteralPath $Archive -DestinationPath $bin }
else { Copy-Item -LiteralPath (Join-Path $root 'bin') -Destination $bin -Recurse }
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'protocol.js') -Destination (Join-Path $bin 'web\smoke.js')
Write-Output "Protocol: $dir"
$process=Start-Process -FilePath (Join-Path $bin 'freemd.exe') -ArgumentList @('--self-test',('"' + $dir + '"')) -PassThru -WindowStyle Hidden
if (!$process.WaitForExit(60000)) { throw "Timed out: $($process.Id)" }
$result=Get-Content -LiteralPath (Join-Path $dir 'result.json') -Raw -Encoding utf8 | ConvertFrom-Json
if ($result.error) {throw $result.error}
if ($result.checks.Count -ne 12) {throw 'Incomplete protocol checks'}
if ((Get-FileHash -LiteralPath $copy).Hash -ne $hash -or (Get-FileHash -LiteralPath $Fixture).Hash -ne $hash) {throw 'Unexpected change to sample'}
$result | ConvertTo-Json -Compress
Write-Output "Unchanged SHA-256: $hash"
