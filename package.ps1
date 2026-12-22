[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
$bin=Join-Path $PSScriptRoot 'bin'
$zip=Join-Path $PSScriptRoot 'freemd-Windows-x64.zip'
$items=@('freemd.exe','Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll','LICENSE.txt','NOTICE.txt','使用指南.md','编辑说明.md','web')
$items=@($items | ForEach-Object { Join-Path $bin $_ })
if(Test-Path -LiteralPath (Join-Path $bin 'web\smoke.js')) {throw 'Test scripts must not be packaged'}
Compress-Archive -LiteralPath $items -DestinationPath $zip -CompressionLevel Optimal -Force
Get-FileHash -LiteralPath $zip | Format-List
