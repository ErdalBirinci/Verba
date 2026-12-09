$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = Split-Path -Parent $PSScriptRoot
$source = Join-Path $root "extension"
$downloadDir = Join-Path $root "landing\download"

# The manifest is the one place the version lives, so the file name cannot drift.
$version = (Get-Content (Join-Path $source "manifest.json") -Raw | ConvertFrom-Json).version
$out = Join-Path $downloadDir ("verba-{0}.zip" -f $version)

New-Item -ItemType Directory -Force -Path $downloadDir | Out-Null
if (Test-Path $out) { Remove-Item $out -Force }

# Compress-Archive writes Windows-style separators on some .NET versions, which
# breaks extraction (and Web Store uploads). Build the archive by hand so every
# entry name uses forward slashes, as the ZIP spec expects.
$files = @(Get-ChildItem -Path $source -Recurse -File | Sort-Object FullName)
$zip = [System.IO.Compression.ZipFile]::Open($out, [System.IO.Compression.ZipArchiveMode]::Create)

try {
    foreach ($file in $files) {
        $relative = $file.FullName.Substring($source.Length + 1) -replace '\\', '/'
        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
            $zip,
            $file.FullName,
            $relative,
            [System.IO.Compression.CompressionLevel]::Optimal
        ) | Out-Null
    }
}
finally {
    $zip.Dispose()
}

Write-Output ("wrote {0} ({1} files)" -f $out, $files.Count)
