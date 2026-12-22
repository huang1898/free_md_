[CmdletBinding()]
param([string]$Cache = (Join-Path ([IO.Path]::GetTempPath()) 'Inkstone-render-packages'))

# No npm install or lifecycle scripts. Every distribution is pinned to the npm registry SHA-512.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$dest = Join-Path (Split-Path -Parent $PSScriptRoot) 'web\vendor\render'
[void][IO.Directory]::CreateDirectory($Cache)
[void][IO.Directory]::CreateDirectory($dest)

function Get-VerifiedArchive([string]$Package, [string]$Version, [string]$Sha512) {
    $name = $Package.Split('/')[-1] + '-' + $Version + '.tgz'
    $file = Join-Path $Cache $name
    if (!(Test-Path -LiteralPath $file -PathType Leaf)) {
        $url = "https://registry.npmjs.org/$Package/-/$name"
        Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $file -TimeoutSec 300
    }
    $digest = [Security.Cryptography.SHA512]::Create()
    try { $hash = [Convert]::ToBase64String($digest.ComputeHash([IO.File]::ReadAllBytes($file))) }
    finally { $digest.Dispose() }
    if ($hash -cne $Sha512) { throw "Package verification failed: $file" }
    return $file
}
function Expand-Selected([string]$Archive, [int]$Strip, [string[]]$Names) {
    & tar.exe -xf $Archive -C $dest --strip-components $Strip @Names
    if ($LASTEXITCODE) { throw "Could not extract $Archive" }
}
function Copy-Notice([string]$Archive, [string]$Name) {
    Expand-Selected $Archive 1 @('package/LICENSE')
    Move-Item -LiteralPath (Join-Path $dest 'LICENSE') -Destination (Join-Path $dest "$Name-LICENSE.txt") -Force
}
$katex = Get-VerifiedArchive 'katex' '0.19.1' 'jG8uKntjSEcm2EpQOh0XturpPuuC9r3Sq5HLHdsFdWZT27E672SF19QEi+of0/YeOy15lDgRhKvr5614uRrEfA=='
$mermaid = Get-VerifiedArchive 'mermaid' '13.0.0' '0Uk8PJOpT+swi1Pl+tuja0rpeBFNpC8KXNQwFqyBvggxR3ywmM6fA4JJDSJCTjFvPHSjlly7dsuedjHZR4GGIQ=='
$highlight = Get-VerifiedArchive '@highlightjs/cdn-assets' '11.13.0' 'MLjGCvvXhQmBPuCFA0UWl7FGwL8mAsHASG6XJ2PdEq2ZGy/bVwEZRejnUIWzvfbtxUFR0ULNYU0jaw6pHjYJPg=='
Expand-Selected $katex 2 @('package/dist/katex.min.js','package/dist/katex.min.css','package/dist/fonts')
Copy-Notice $katex 'KaTeX'
Expand-Selected $mermaid 2 @('package/dist/mermaid.min.js')
Expand-Selected $mermaid 1 @('package/THIRD_PARTY_NOTICES')
Copy-Notice $mermaid 'Mermaid'
Expand-Selected $highlight 1 @('package/highlight.min.js')
Expand-Selected $highlight 2 @('package/styles/github.min.css')
Move-Item -LiteralPath (Join-Path $dest 'github.min.css') -Destination (Join-Path $dest 'highlight.min.css') -Force
Copy-Notice $highlight 'highlight.js'

# Include the complete set of browser grammars in archive order. Each registers once against hljs.
$targets = @(tar.exe -tf $highlight | Where-Object { $_ -match '^package/languages/[a-z0-9_-]+\.min\.js$' })
if ($LASTEXITCODE) { throw 'Unable to enumerate language packs.' }
$work = Join-Path $Cache 'highlight-extras'
[void][IO.Directory]::CreateDirectory($work)
& tar.exe -xf $highlight -C $work --strip-components 2 @targets
if ($LASTEXITCODE) { throw 'Unable to extract language packs.' }
$utf8 = New-Object Text.UTF8Encoding($false)
$bundle = New-Object Text.StringBuilder
foreach ($target in $targets) {
    $item = $target.Split('/')[-1]
    $lang = $item.Split('.')[0]
    $code = [IO.File]::ReadAllText((Join-Path $work $item))
    [void]$bundle.Append("`n;if(!hljs.getLanguage('$lang')){`n$code`n}`n")
}
[IO.File]::AppendAllText((Join-Path $dest 'highlight.min.js'),$bundle.ToString(),$utf8)
Write-Output "Ready: KaTeX 0.19.1, Mermaid 13.0.0, highlight.js 11.13.0 in $dest"
