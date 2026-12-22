[CmdletBinding()]
param([string]$OutputDirectory = "bin", [string]$WebViewDir = $env:FREEMD_WEBVIEW)
$ErrorActionPreference = "Stop"
if (-not $WebViewDir) {
    $WebViewDir = Join-Path $PSScriptRoot 'runtime\webview2'
}
$compiler = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$bin = [IO.Directory]::CreateDirectory((Join-Path $PSScriptRoot $OutputDirectory)).FullName
foreach ($dll in "Microsoft.Web.WebView2.Core.dll","Microsoft.Web.WebView2.WinForms.dll","WebView2Loader.dll","LICENSE.txt","NOTICE.txt") {
    $dest = Join-Path $bin $dll
    $src = Join-Path $WebViewDir $dll
    if (!(Test-Path -LiteralPath $src)) { throw "Run scripts\webview.ps1 or set -WebViewDir" }
    Copy-Item -LiteralPath $src -Destination $dest -Force
}
$sources = @(Get-ChildItem -LiteralPath "$PSScriptRoot\native" -File -Filter "*.cs" | Select-Object -ExpandProperty FullName)
$flags = @('/nologo','/target:winexe','/platform:x64','/langversion:5','/codepage:65001','/warn:4','/warnaserror+','/optimize+',
    '/reference:System.dll,System.Core.dll,System.Web.Extensions.dll,System.Drawing.dll,System.Windows.Forms.dll,System.IO.Compression.dll,System.Xml.dll,System.Xml.Linq.dll',
    "/reference:$bin\Microsoft.Web.WebView2.Core.dll","/reference:$bin\Microsoft.Web.WebView2.WinForms.dll",
    "/win32manifest:$PSScriptRoot\native\app.manifest","/out:$bin\freemd.exe")
if (Test-Path -LiteralPath "$PSScriptRoot\native\freemd.ico") { $flags += "/win32icon:$PSScriptRoot\native\freemd.ico" }
& $compiler @flags @sources
if ($LASTEXITCODE) { throw "Build failed" }
Copy-Item -LiteralPath "$PSScriptRoot\web" -Destination $bin -Recurse -Force
Copy-Item -LiteralPath "$PSScriptRoot\使用指南.md","$PSScriptRoot\编辑说明.md" -Destination $bin -Force
Write-Output "Built $bin\freemd.exe"
