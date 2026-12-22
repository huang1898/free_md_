[CmdletBinding()]
param([string]$PackagePath)

$ErrorActionPreference = 'Stop'
$version = '1.0.2365.46'
$sha256 = '1B0146D842344B8462520FB38AD8EFF46E52031C19B955376C227BEC619FAEFD'
$uri = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg"
$output = Join-Path (Split-Path -Parent $PSScriptRoot) 'runtime\webview2'
$entries = @(
    'lib/net45/Microsoft.Web.WebView2.Core.dll'
    'lib/net45/Microsoft.Web.WebView2.WinForms.dll'
    'runtimes/win-x64/native/WebView2Loader.dll'
    'LICENSE.txt'
    'NOTICE.txt'
)

# Microsoft deployment guidance:
# https://learn.microsoft.com/microsoft-edge/webview2/concepts/distribution#files-to-ship-with-the-app
Add-Type -AssemblyName System.IO.Compression.FileSystem
$stage = Join-Path ([IO.Path]::GetTempPath()) ("Inkstone-WebView2-" + [Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($stage)
try {
    $package = Join-Path $stage 'sdk.nupkg'
    if ($PackagePath) {
        Copy-Item -LiteralPath $PackagePath -Destination $package
    } else {
        & curl.exe --fail --silent --show-error --proto '=https' --connect-timeout 25 --max-time 360 --retry 2 --output $package $uri
        if ($LASTEXITCODE -ne 0) { throw "NuGet download failed (curl exit $LASTEXITCODE)." }
    }
    if ((Get-FileHash -LiteralPath $package -Algorithm SHA256).Hash -ne $sha256) {
        throw "Unexpected SDK package checksum. Expected Microsoft.Web.WebView2 $version from nuget.org."
    }
    $archive = [IO.Compression.ZipFile]::OpenRead($package)
    try {
        foreach ($entry in $entries) {
            $file = $archive.GetEntry($entry)
            if ($null -eq $file) { throw "Missing SDK file: $entry" }
            $path = Join-Path $stage $file.Name
            [IO.Compression.ZipFileExtensions]::ExtractToFile($file, $path)
            if ($file.Name.EndsWith('.dll')) {
                $signature = Get-AuthenticodeSignature -LiteralPath $path
                $fileVersion = [Diagnostics.FileVersionInfo]::GetVersionInfo($path).FileVersion
                if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '^CN=Microsoft Corporation,' -or $fileVersion -ne $version) {
                    throw "Unexpected Microsoft signature or file version: $entry ($($signature.Status), $fileVersion)"
                }
                Write-Output "$($file.Name) $fileVersion - verified Microsoft Authenticode signature."
            }
        }
    } finally {
        $archive.Dispose()
    }
    [void][IO.Directory]::CreateDirectory($output)
    foreach ($entry in $entries) {
        $name = [IO.Path]::GetFileName($entry)
        Copy-Item -LiteralPath (Join-Path $stage $name) -Destination (Join-Path $output $name) -Force
    }
    Write-Output "Microsoft.Web.WebView2 $version (net45, x64) extracted to $output"
} finally {
    # Only delete the fixed set of staged files created above.
    foreach ($entry in ($entries + 'sdk.nupkg')) {
        $file = Join-Path $stage ([IO.Path]::GetFileName($entry))
        if (Test-Path -LiteralPath $file -PathType Leaf) { Remove-Item -LiteralPath $file }
    }
    [IO.Directory]::Delete($stage, $false)
}
