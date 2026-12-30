# Installs Offcuts for the current user only. No administrator rights needed.
# Stop at the first error instead of carrying on with a half-finished install.
$ErrorActionPreference = 'Stop'
# The Electron version, its official download, and the checksum Electron published for that exact file.
$version = '45.8.2'
$sha256  = '995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3'
$url     = "https://github.com/electron/electron/releases/download/v$version/electron-v$version-win32-x64.zip"
# Where the app goes, and a note of which Electron version is already there.
$target  = Join-Path $env:LOCALAPPDATA 'Offcuts'
$exe     = Join-Path $target 'Offcuts.exe'
$stamp   = Join-Path $target 'runtime.txt'
try {
  # Windows cannot replace files that are in use.
  if (Get-Process -Name 'Offcuts' -ErrorAction SilentlyContinue) { throw 'Offcuts is open. Close it, then run Install.bat again.' }
  # Updates skip the large download when the right Electron version is already installed.
  $have = (Test-Path $exe) -and (Test-Path $stamp) -and ((Get-Content $stamp -TotalCount 1) -eq $version)
  if (-not $have) {
    $zip = Join-Path ([IO.Path]::GetTempPath()) "offcuts-electron-$version.zip"
    Write-Host 'Downloading Electron, the app runtime (about 160 MB), from GitHub...'
    # curl.exe comes with Windows 10 and 11 and shows a progress bar.
    & curl.exe -L --fail --retry 3 --progress-bar -o $zip $url
    if ($LASTEXITCODE -ne 0) { throw 'The download failed. Check your connection and run Install.bat again.' }
    # Refuse the file if it is not exactly the one Electron released.
    if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $sha256) { Remove-Item $zip; throw 'The download did not match its published checksum, so it was discarded. Run Install.bat again.' }
    Write-Host 'Unpacking...'
    # Unpack into a clean folder, then name the program Offcuts. Music and settings live elsewhere and are not touched.
    if (Test-Path $target) { Remove-Item $target -Recurse -Force }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory($zip, $target)
    Rename-Item (Join-Path $target 'electron.exe') 'Offcuts.exe'
    Set-Content $stamp $version
    Remove-Item $zip
  }
  $resources = Join-Path $target 'resources'
  # Replace the app's own files with the ones next to this script.
  $appDir = Join-Path $resources 'app'
  if (Test-Path $appDir) { Remove-Item $appDir -Recurse -Force }
  # Clear leftovers from automatic updates, so an old download can't replace what was just installed.
  foreach ($left in 'app-next', 'app-part', 'app-old', 'app-broken', 'update-state.json') { $leftPath = Join-Path $resources $left; if (Test-Path $leftPath) { Remove-Item $leftPath -Recurse -Force } }
  Copy-Item (Join-Path $PSScriptRoot 'app') $appDir -Recurse
  # Shortcuts on the desktop and in the Start menu.
  $shell = New-Object -ComObject WScript.Shell
  foreach ($place in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
    $link = $shell.CreateShortcut((Join-Path $place 'Offcuts.lnk'))
    $link.TargetPath = $exe
    $link.WorkingDirectory = $target
    $link.IconLocation = Join-Path $appDir 'ui\icon.ico'
    $link.Save()
  }
  Write-Host 'Installed. Opening Offcuts...'
  Start-Process $exe
} catch {
  # Show the reason in red. The exit code makes Install.bat pause so it can be read.
  Write-Host $_.Exception.Message -ForegroundColor Red
  exit 1
}
