param(
    [switch]$Desktop,
    [switch]$Startup,
    [switch]$Remove
)

$ErrorActionPreference = "Stop"

if (-not $Desktop -and -not $Startup) {
    $Desktop = $true
}

$RootDir = Split-Path -Parent $PSScriptRoot
$VbsPath = Join-Path $RootDir "Sentai Studio.vbs"
$IconPath = Join-Path (Join-Path $RootDir "app") "favicon.ico"
$WscriptExe = Join-Path ([Environment]::GetFolderPath("System")) "wscript.exe"
$DesktopShortcut = Join-Path ([Environment]::GetFolderPath("Desktop")) "Sentai Studio.lnk"
$StartupShortcut = Join-Path ([Environment]::GetFolderPath("Startup")) "Sentai Studio.lnk"

$shell = $null
try {
    $shell = New-Object -ComObject WScript.Shell

    if ($Desktop) {
        if ($Remove) {
            if (Test-Path -LiteralPath $DesktopShortcut) {
                Remove-Item -LiteralPath $DesktopShortcut -Force
                Write-Output "Removed Desktop shortcut: $DesktopShortcut"
            }
        } else {
            if (-not (Test-Path -LiteralPath $VbsPath)) {
                throw "Launcher not found: $VbsPath"
            }
            $sc = $shell.CreateShortcut($DesktopShortcut)
            $sc.TargetPath = $WscriptExe
            $sc.Arguments = "`"$VbsPath`""
            $sc.WorkingDirectory = $RootDir
            $sc.Description = "Sentai Studio - 3D Agent Workspace"
            if (Test-Path -LiteralPath $IconPath) {
                $sc.IconLocation = "$IconPath,0"
            }
            $sc.Save()
            Write-Output "Created Desktop shortcut: $DesktopShortcut"
        }
    }

    if ($Startup) {
        if ($Remove) {
            if (Test-Path -LiteralPath $StartupShortcut) {
                Remove-Item -LiteralPath $StartupShortcut -Force
                Write-Output "Removed Startup shortcut: $StartupShortcut"
            }
        } else {
            if (-not (Test-Path -LiteralPath $VbsPath)) {
                throw "Launcher not found: $VbsPath"
            }
            $sc = $shell.CreateShortcut($StartupShortcut)
            $sc.TargetPath = $WscriptExe
            $sc.Arguments = "`"$VbsPath`" --no-open"
            $sc.WorkingDirectory = $RootDir
            $sc.Description = "Sentai Studio - 3D Agent Workspace (System Tray)"
            if (Test-Path -LiteralPath $IconPath) {
                $sc.IconLocation = "$IconPath,0"
            }
            $sc.Save()
            Write-Output "Created Startup shortcut: $StartupShortcut"
        }
    }
} finally {
    if ($shell) {
        [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($shell)
    }
}
