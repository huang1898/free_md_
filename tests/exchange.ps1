$ErrorActionPreference = 'Stop'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$exe = Join-Path ([System.IO.Path]::GetTempPath()) "InkstoneExchange-$([Guid]::NewGuid().ToString('N')).exe"
$root = Split-Path -Parent $PSScriptRoot
$sources = @((Join-Path $root 'native\Disk.cs'), (Join-Path $root 'native\Exchange.cs'), (Join-Path $PSScriptRoot 'ExchangeTests.cs'))
try {
    & $compiler /nologo /noconfig /target:exe /platform:x64 /langversion:5 /codepage:65001 /warn:4 /warnaserror+ /reference:System.dll,System.Core.dll,System.Drawing.dll,System.Xml.dll,System.Xml.Linq.dll,System.IO.Compression.dll "/out:$exe" @sources
    if ($LASTEXITCODE -ne 0) { throw "Exchange tests could not compile ($LASTEXITCODE)." }
    & $exe
    if ($LASTEXITCODE -ne 0) { throw "Exchange tests failed ($LASTEXITCODE)." }
} finally {
    if (Test-Path -LiteralPath $exe) { Remove-Item -LiteralPath $exe }
}
