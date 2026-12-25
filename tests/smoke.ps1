param([string]$Fixture, [string]$Archive, [switch]$Search)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$dir=Join-Path $env:TEMP ('freemd-check-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $dir | Out-Null
Write-Output "Smoke: $dir"
$copy=Join-Path $dir 'fixture.md'
$log=Join-Path $dir 'result.json'
if ($Fixture) {
    Copy-Item -LiteralPath $Fixture -Destination $copy
} else {
    $png=[Convert]::FromBase64String('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=')
    [IO.File]::WriteAllBytes((Join-Path $dir 'image.png'),$png)
    [IO.File]::WriteAllText($copy,("# Markdown"+[Environment]::NewLine*2+"freemd preview"+[Environment]::NewLine*2+("![sample](image.png)"+[Environment]::NewLine*2)*3),[Text.UTF8Encoding]::new($false))
}
$hash=(Get-FileHash -LiteralPath $copy).Hash
$bin=Join-Path $dir 'bin'
if ($Archive) {Expand-Archive -LiteralPath $Archive -DestinationPath $bin}
else {Copy-Item -LiteralPath (Join-Path $root 'bin') -Destination $bin -Force -Recurse}
$info=(Get-Item -LiteralPath (Join-Path $bin 'freemd.exe')).VersionInfo
if ($info.ProductName -cne 'freemd' -or $info.FileDescription -cne 'freemd' -or $info.OriginalFilename -cne 'freemd.exe') {throw 'Unexpected application name'}
foreach($doc in '编辑说明.md','使用指南.md') {
    if ((Get-FileHash -LiteralPath (Join-Path $bin $doc)).Hash -ne (Get-FileHash -LiteralPath (Join-Path $root $doc)).Hash) {throw "Outdated document: $doc"}
}
$script=Join-Path $bin 'web\smoke.js'
$scenario=if ($Search) {'search.js'} else {'smoke.js'}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot $scenario) -Destination $script -Force
$process=Start-Process -FilePath (Join-Path $bin 'freemd.exe') -ArgumentList @('--self-test',('"' + $dir + '"')) -PassThru -WindowStyle Hidden
if (!$process.WaitForExit(60000)) { throw "Smoke window timed out. PID $($process.Id)" }
$data=Get-Content -LiteralPath $log -Raw -Encoding utf8 | ConvertFrom-Json
if ($data.error) { throw $data.error }
$data | ConvertTo-Json -Depth 5 -Compress
if ((Get-FileHash -LiteralPath $copy).Hash -ne $hash) { throw 'File bytes changed after roundtrip' }
if ($Search) {
  if ($Fixture -and (Get-FileHash -LiteralPath $Fixture).Hash -ne $hash) { throw 'Source file changed' }
  Write-Output ("WebView2 search: {0} checks passed." -f $data.results.Count)
  return
}
foreach($ext in 'html','txt','png','pdf','docx','epub','rtf'){
  $f=Get-Item -LiteralPath (Join-Path $dir "output.$ext")
  if ($f.Length -lt 10) {throw "Invalid $ext output"}
  Write-Output "$ext $($f.Length)"
}
if (!(Test-Path -LiteralPath (Join-Path $dir 'plain.html'))) {throw 'Missing HTML without styles'}
Write-Output ("WebView2: {0} checks passed." -f $data.results.Count)
