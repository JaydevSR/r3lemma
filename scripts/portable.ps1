param([Parameter(Mandatory)][string]$Destination)

# A portable Windows build has an explicit allowlist. Never archive a
# checkout, working project, browser profile or developer review folder.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = Split-Path -Parent $PSScriptRoot
$version = (Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
$directory = (Get-Item -LiteralPath $Destination).FullName
$zip = Join-Path $directory "r3lemma-v$version-windows-x64.zip"
$files = [ordered]@{
    'r3lemma.exe' = 'src-tauri/target/release/r3lemma.exe'
    'LICENSE' = 'LICENSE'
    'BRANDING.md' = 'BRANDING.md'
    'THIRD_PARTY_NOTICES.md' = 'THIRD_PARTY_NOTICES.md'
    'docs/guide.md' = 'docs/guide.md'
    'experiments/finite-size/brief.md' = 'experiments/finite-size/brief.md'
    'experiments/finite-size/measurements.csv' = 'experiments/finite-size/measurements.csv'
    'skills/initialize-research-project/SKILL.md' = 'skills/initialize-research-project/SKILL.md'
    'RUST-NOTICES.txt' = 'src-tauri/notices/RUST-NOTICES.txt'
    'WebView2Loader-LICENSE.txt' = 'src-tauri/notices/WebView2Loader-LICENSE.txt'
    'WebView2Loader-NOTICE.txt' = 'src-tauri/notices/WebView2Loader-NOTICE.txt'
    'skills/r3lemma-handoff/SKILL.md' = 'skills/r3lemma-handoff/SKILL.md'
    'skills/r3lemma-handoff/example.md' = 'skills/r3lemma-handoff/example.md'
}
# Tauri copies the DLL beside GNU builds. MSVC links the loader statically.
$loader = 'src-tauri/target/release/WebView2Loader.dll'
if (Test-Path -LiteralPath (Join-Path $root $loader) -PathType Leaf) {
    $files['WebView2Loader.dll'] = $loader
}
foreach ($source in $files.Values) {
    $file = Get-Item -LiteralPath (Join-Path $root $source)
    if ($file.Length -le 0) { throw "Missing or empty file $source" }
}
$binary = Get-Item -LiteralPath (Join-Path $root $files['r3lemma.exe'])
if ($binary.VersionInfo.ProductVersion -ne $version) { throw 'Rebuild the release executable before packaging.' }
$archive = [System.IO.Compression.ZipFile]::Open($zip, [System.IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($pair in $files.GetEnumerator()) {
        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
            $archive, (Join-Path $root $pair.Value), $pair.Key
        ) | Out-Null
    }
} finally {
    $archive.Dispose()
}
$check = [System.IO.Compression.ZipFile]::OpenRead($zip)
try {
    if (Compare-Object @($files.Keys) @($check.Entries.FullName)) { throw 'Unexpected portable package contents.' }
} finally {
    $check.Dispose()
}
Get-FileHash -LiteralPath $zip
