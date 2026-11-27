# DEX report for the Rocket Guardian / Star Defender Android app.
#
# Run it in Android Studio's Terminal, from the project folder (the one with
# gradlew.bat):
#
#   powershell -ExecutionPolicy Bypass -File dex-report.ps1
#
# It builds the debug and release APKs, then prints:
#   - DEX size without R8 (debug) and with R8 (release), and how much smaller
#   - how many classes R8 removed (shrinking) and renamed (obfuscation)
#   - how many classes your keep rules lock in place (they can't be optimized)
#   - the R8 summary Google Play reads from the app bundle (r8.json), if you
#     have built one with Build > Generate Signed App Bundle
#
# Add -NoBuild to skip the build and only read what's already there.
# These are close estimates; the official numbers are in Play Console.

param([switch]$NoBuild)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Find-First($pattern) {
  $f = Get-ChildItem -Path $pattern -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  return $f
}

function Get-DexBytes($apkPath) {
  $zip = [IO.Compression.ZipFile]::OpenRead($apkPath)
  try {
    $sum = 0
    foreach ($e in $zip.Entries) {
      if ($e.FullName -match '^classes\d*\.dex$') { $sum += $e.Length }
    }
    return $sum
  } finally {
    $zip.Dispose()
  }
}

function Pct($part, $whole) {
  if ($whole -le 0) { return "n/a" }
  return ("{0:N1}%" -f (100.0 * $part / $whole))
}

function MB($bytes) { return ("{0:N2} MB" -f ($bytes / 1MB)) }

if (-not (Test-Path ".\gradlew.bat")) {
  Write-Host "Run this from your Android project folder (the one with gradlew.bat)." -ForegroundColor Red
  exit 1
}

if (-not $NoBuild) {
  Write-Host "Building debug and release APKs (this takes a minute)..."
  & .\gradlew.bat :app:assembleDebug :app:assembleRelease
  if ($LASTEXITCODE -ne 0) {
    Write-Host "The build failed. Fix the error above, then run this again." -ForegroundColor Red
    exit 1
  }
}

Write-Host ""
Write-Host "=== DEX size ===" -ForegroundColor Cyan
$debugApk = Find-First "app\build\outputs\apk\debug\*.apk"
$releaseApk = Find-First "app\build\outputs\apk\release\*.apk"
if ($debugApk -and $releaseApk) {
  $d = Get-DexBytes $debugApk.FullName
  $r = Get-DexBytes $releaseApk.FullName
  Write-Host ("Without R8 (debug):  {0}" -f (MB $d))
  Write-Host ("With R8 (release):   {0}" -f (MB $r))
  Write-Host ("Smaller by:          {0}" -f (Pct ($d - $r) $d))
  Write-Host ("APK size: debug {0}, release {1}" -f (MB $debugApk.Length), (MB $releaseApk.Length))
  if ($r -ge $d * 0.9) {
    Write-Host "Release DEX is nearly as big as debug: R8 is probably off. See ANDROID_RELEASE.md step 1." -ForegroundColor Yellow
  }
} else {
  Write-Host "Couldn't find both APKs under app\build\outputs\apk\." -ForegroundColor Yellow
}

Write-Host ""
Write-Host "=== What R8 did (release) ===" -ForegroundColor Cyan
$mapDir = "app\build\outputs\mapping\release"
$mapping = Join-Path $mapDir "mapping.txt"
$seeds = Join-Path $mapDir "seeds.txt"
$usage = Join-Path $mapDir "usage.txt"
if (-not (Test-Path $mapping)) {
  Write-Host "No mapping.txt: R8 didn't run on the release build. Turn it on (ANDROID_RELEASE.md step 1)." -ForegroundColor Yellow
} else {
  $total = 0
  $renamed = 0
  foreach ($line in [IO.File]::ReadLines((Resolve-Path $mapping).Path)) {
    if ($line.Length -eq 0 -or $line.StartsWith(" ") -or $line.StartsWith("#")) { continue }
    if ($line -match '^(\S+) -> (\S+):$') {
      $total++
      if ($Matches[1] -ne $Matches[2]) { $renamed++ }
    }
  }
  $removed = 0
  if (Test-Path $usage) {
    foreach ($line in [IO.File]::ReadLines((Resolve-Path $usage).Path)) {
      if ($line.Length -gt 0 -and -not $line.StartsWith(" ") -and -not $line.EndsWith(":")) { $removed++ }
    }
  }
  $kept = 0
  if (Test-Path $seeds) {
    $keptSet = @{}
    foreach ($line in [IO.File]::ReadLines((Resolve-Path $seeds).Path)) {
      if ($line.Length -eq 0) { continue }
      $cls = ($line -split ':')[0].Trim()
      $keptSet[$cls] = $true
    }
    $kept = $keptSet.Count
  }
  $before = $total + $removed
  Write-Host ("Classes before R8:              {0}" -f $before)
  Write-Host ("Removed as unused (shrinking):  {0}  ({1})" -f $removed, (Pct $removed $before))
  Write-Host ("Renamed (obfuscation):          {0}  ({1} of what's left)" -f $renamed, (Pct $renamed $total))
  if (Test-Path $seeds) {
    Write-Host ("Locked by keep rules:           {0}  ({1}); the rest ({2}) R8 may optimize" -f $kept, (Pct $kept $before), (Pct ($before - $kept) $before))
  } else {
    Write-Host "No seeds.txt, so the keep-rule count is unknown."
  }
}

Write-Host ""
Write-Host "=== Google Play's view (app bundle) ===" -ForegroundColor Cyan
$aab = Find-First "app\release\*.aab"
if (-not $aab) { $aab = Find-First "app\build\outputs\bundle\release\*.aab" }
if (-not $aab) {
  Write-Host "No .aab yet. Build one with Build > Generate Signed App Bundle, then run: dex-report.ps1 -NoBuild"
} else {
  $zip = [IO.Compression.ZipFile]::OpenRead($aab.FullName)
  try {
    $entry = $zip.Entries | Where-Object { $_.FullName -eq "BUNDLE-METADATA/com.android.tools/r8.json" } | Select-Object -First 1
    if (-not $entry) {
      Write-Host "This bundle has no r8.json (it needs Android Gradle Plugin 8.10 or newer, with R8 on)." -ForegroundColor Yellow
    } else {
      $reader = New-Object IO.StreamReader($entry.Open())
      $json = $reader.ReadToEnd()
      $reader.Dispose()
      $out = Join-Path (Get-Location) "r8-summary.json"
      [IO.File]::WriteAllText($out, $json)
      Write-Host ("Saved the bundle's R8 summary to {0}" -f $out)
      Write-Host "Send that file to Claude to read the Optimization, Shrinking and Obfuscation numbers."
    }
  } finally {
    $zip.Dispose()
  }
}
Write-Host ""
