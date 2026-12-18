<#
  Knowledge Gate - get story CDs ready for Story Library -> "Upload many (zip)".

  Looks through the CD folder (and all folders inside it) and puts everything to upload in ONE folder:
    - every .zip already there (one story with its resources) is copied as it is;
    - every folder with loose story files (.swf) is zipped, with its resources and sub-folders.
  Nothing in the CD folder is changed.

  Run (in PowerShell):
    powershell -ExecutionPolicy Bypass -File "$HOME\Downloads\make-story-zips.ps1"
  Another folder:
    powershell -ExecutionPolicy Bypass -File "$HOME\Downloads\make-story-zips.ps1" -Source "D:\Stories"
#>
param(
  [string]$Source = "E:\Readers\CD",
  [string]$Output = (Join-Path ([Environment]::GetFolderPath("Desktop")) "story-zips")
)
$ErrorActionPreference = "Stop"
$MaxBytes = 2GB

if (-not (Test-Path -LiteralPath $Source)) { Write-Host "Folder not found: $Source" -ForegroundColor Red; exit 1 }
$sep = [IO.Path]::DirectorySeparatorChar
$Source = (Resolve-Path -LiteralPath $Source).Path.TrimEnd($sep)
New-Item -ItemType Directory -Force -Path $Output | Out-Null

# a file name from the path inside the CD folder: "CD 1\Lion\story.zip" -> "CD 1 - Lion - story.zip"
function Get-FlatName([string]$full) {
  $rel = $full.Substring($Source.Length).TrimStart($sep)
  if (-not $rel) { $rel = Split-Path $Source -Leaf }
  $name = ($rel -replace '[\\/]+', ' - ') -replace '[<>:"|?*]', '_'
  if ($name.Length -gt 150) { $name = $name.Substring($name.Length - 150) }
  return $name
}
function Get-Size([string]$dir) {
  $s = (Get-ChildItem -LiteralPath $dir -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum
  if ($s) { return [long]$s } else { return 0 }
}
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$skipExt = @('.exe', '.dll', '.ini', '.inf', '.zip', '.ico', '.db', '.lnk', '.bat', '.cmd')
# zips a folder (with its sub-folders), names kept in UTF-8; CD player programs are left out
function New-StoryZip([string]$dir, [string]$dest) {
  $leaf = Split-Path $dir -Leaf
  $fs = [System.IO.File]::Open($dest, [System.IO.FileMode]::CreateNew)
  try {
    $zip = New-Object System.IO.Compression.ZipArchive($fs, [System.IO.Compression.ZipArchiveMode]::Create, $false, [System.Text.Encoding]::UTF8)
    try {
      Get-ChildItem -LiteralPath $dir -Recurse -File -Force -ErrorAction SilentlyContinue |
        Where-Object { $skipExt -notcontains $_.Extension.ToLower() -and -not $_.Name.StartsWith('.') } |
        ForEach-Object {
          $entry = $leaf + '/' + ($_.FullName.Substring($dir.Length).TrimStart($sep) -replace '[\\/]', '/')
          [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $entry, [System.IO.Compression.CompressionLevel]::Optimal)
        }
    } finally { $zip.Dispose() }
  } finally { $fs.Dispose() }
}
$done = 0; $big = @(); $failed = @()

# 1. zips that are already there
$zips = Get-ChildItem -LiteralPath $Source -Recurse -File -Filter *.zip -ErrorAction SilentlyContinue
foreach ($z in $zips) {
  $name = Get-FlatName $z.FullName
  $dest = Join-Path $Output $name
  if ($z.Length -gt $MaxBytes) { $big += $z.FullName; continue }
  if ((Test-Path -LiteralPath $dest) -and ((Get-Item -LiteralPath $dest).Length -eq $z.Length)) { Write-Host "  already there: $name"; $done++; continue }
  Write-Host "Copying  $name"
  Copy-Item -LiteralPath $z.FullName -Destination $dest -Force
  $done++
}

# 2. folders with loose SWF stories (a folder inside one that is zipped already goes with it)
$swfDirs = Get-ChildItem -LiteralPath $Source -Recurse -File -Filter *.swf -ErrorAction SilentlyContinue |
  ForEach-Object { $_.DirectoryName } | Sort-Object -Unique | Sort-Object Length
$chosen = @()
foreach ($d in $swfDirs) {
  if ($chosen | Where-Object { $d -eq $_ -or $d.StartsWith($_ + $sep) }) { continue }
  $chosen += $d
}
foreach ($d in $chosen) {
  $name = (Get-FlatName $d) + ".zip"
  $dest = Join-Path $Output $name
  if (Test-Path -LiteralPath $dest) { Write-Host "  already there: $name"; $done++; continue }
  if ((Get-Size $d) -gt $MaxBytes) { $big += $d; continue }
  Write-Host "Zipping  $name"
  try {
    New-StoryZip $d $dest
    $done++
  } catch {
    $failed += "$d  ($($_.Exception.Message))"
    if (Test-Path -LiteralPath $dest) { Remove-Item -LiteralPath $dest -Force }
  }
}

Write-Host ""
Write-Host "Ready: $done zip file(s) in $Output" -ForegroundColor Green
if ($big.Count) {
  Write-Host "Bigger than 2 GB - zip these in smaller parts (one story folder per zip):" -ForegroundColor Yellow
  $big | ForEach-Object { Write-Host "  $_" }
}
if ($failed.Count) {
  Write-Host "Could not zip:" -ForegroundColor Red
  $failed | ForEach-Object { Write-Host "  $_" }
}
Write-Host "Next: Story Library -> Upload many (zip) -> choose the files in this folder (Ctrl+A selects all)."
if ($env:OS -eq 'Windows_NT') { Start-Process explorer.exe $Output }
