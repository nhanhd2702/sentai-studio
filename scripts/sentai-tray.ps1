param(
    [int]$Port = 4320,
    [string]$BindHost = "127.0.0.1",
    [switch]$NoOpen,
    [switch]$Stop,
    [switch]$Status
)

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $PSScriptRoot
$DataDir = if ($env:SENTAI_DATA_DIR -and $env:SENTAI_DATA_DIR.Trim()) {
    $env:SENTAI_DATA_DIR.Trim()
} else {
    Join-Path $RootDir "data"
}
$PidFile = Join-Path $DataDir "sentai.pid"
$LogFile = Join-Path $DataDir "sentai.log"
$ErrLogFile = Join-Path $DataDir "sentai.err.log"
$ServerScript = Join-Path (Join-Path $RootDir "server") "index.mjs"
$BuildIdFile = Join-Path (Join-Path $RootDir ".next") "BUILD_ID"
$IconPath = Join-Path (Join-Path $RootDir "app") "favicon.ico"
$InstallShortcutsScript = Join-Path $PSScriptRoot "install-shortcuts.ps1"
$StartupShortcutPath = Join-Path ([Environment]::GetFolderPath("Startup")) "Sentai Studio.lnk"

$script:managedProc = $null
$script:currentHost = if ($BindHost -and $BindHost.Trim()) { $BindHost.Trim() } else { "127.0.0.1" }
$script:tray = $null
$script:menu = $null
$script:customIcon = $null
$script:lanItem = $null
$script:restartItem = $null
$script:startupItem = $null

function Test-SentaiHealth {
    param([int]$CheckPort)
    $res = $null
    $reader = $null
    try {
        $req = [System.Net.HttpWebRequest]::Create("http://127.0.0.1:$CheckPort/api/health")
        $req.Method = "GET"
        $req.Timeout = 1500
        $req.ReadWriteTimeout = 1500
        $req.Proxy = $null
        $res = $req.GetResponse()
        if ([int]$res.StatusCode -eq 200) {
            $reader = New-Object System.IO.StreamReader($res.GetResponseStream(), [System.Text.Encoding]::UTF8)
            $body = $reader.ReadToEnd()
            $parsed = $body | ConvertFrom-Json
            if ($parsed -and $parsed.ok -eq $true) {
                return $parsed
            }
        }
    } catch {
        return $null
    } finally {
        if ($reader) { $reader.Dispose() }
        if ($res) { $res.Dispose() }
    }
    return $null
}

function Read-SentaiPidRecord {
    param([string]$PathToPid)
    if (-not (Test-Path -LiteralPath $PathToPid)) { return $null }
    try {
        $raw = Get-Content -LiteralPath $PathToPid -Raw -Encoding UTF8 -ErrorAction Stop
        $obj = $raw | ConvertFrom-Json -ErrorAction Stop
        if (-not $obj -or -not $obj.pid) { return $null }
        $pidNum = 0
        if (-not [int]::TryParse([string]$obj.pid, [ref]$pidNum) -or $pidNum -le 0) { return $null }
        return [pscustomobject]@{
            pid = $pidNum
            port = if ($obj.port) { [int]$obj.port } else { $null }
            host = if ($obj.host) { [string]$obj.host } else { $null }
        }
    } catch {
        return $null
    }
}

function Remove-SentaiPidIfMatches {
    param(
        [string]$PathToPid,
        [int]$ExpectedPid = 0
    )
    if (-not (Test-Path -LiteralPath $PathToPid)) { return }
    if ($ExpectedPid -gt 0) {
        $rec = Read-SentaiPidRecord -PathToPid $PathToPid
        if (-not $rec -or $rec.pid -ne $ExpectedPid) { return }
    }
    try {
        Remove-Item -LiteralPath $PathToPid -Force -ErrorAction SilentlyContinue
    } catch {
        # Best-effort PID lockfile cleanup.
    }
}

function Stop-NodeProcessSafely {
    param([int]$TargetPid)
    if ($TargetPid -le 0) { return $false }
    $proc = Get-Process -Id $TargetPid -ErrorAction SilentlyContinue
    if (-not $proc) { return $false }
    if ($proc.ProcessName -ne "node") { return $false }
    try {
        Stop-Process -Id $TargetPid -Force -ErrorAction Stop
        try { [void]$proc.WaitForExit(3000) } catch { }
        return $true
    } catch {
        return $false
    }
}

function Stop-SentaiProcess {
    param(
        [string]$PathToPid,
        $ManagedProc = $null,
        [switch]$OnlyManagedPid
    )
    $stoppedPid = 0
    if ($ManagedProc) {
        try {
            $stoppedPid = [int]$ManagedProc.Id
            if (-not $ManagedProc.HasExited) {
                [void](Stop-NodeProcessSafely -TargetPid $stoppedPid)
            }
        } catch {
            # Managed process may have already exited.
        }
    }
    if ($OnlyManagedPid) {
        if ($stoppedPid -gt 0) {
            Remove-SentaiPidIfMatches -PathToPid $PathToPid -ExpectedPid $stoppedPid
        }
        return
    }
    $rec = Read-SentaiPidRecord -PathToPid $PathToPid
    if ($rec) {
        $pidToStop = [int]$rec.pid
        if ($pidToStop -ne $stoppedPid) {
            [void](Stop-NodeProcessSafely -TargetPid $pidToStop)
        }
        Remove-SentaiPidIfMatches -PathToPid $PathToPid -ExpectedPid $pidToStop
    } elseif (Test-Path -LiteralPath $PathToPid) {
        Remove-SentaiPidIfMatches -PathToPid $PathToPid
    }
}

function Rotate-SentaiLog {
    param(
        [string]$PathToLog,
        [int64]$MaxBytes = 2097152
    )
    if (-not (Test-Path -LiteralPath $PathToLog)) { return }
    try {
        $item = Get-Item -LiteralPath $PathToLog -ErrorAction Stop
        if ($item.Length -ge $MaxBytes) {
            $backup = "$PathToLog.1"
            Move-Item -LiteralPath $PathToLog -Destination $backup -Force -ErrorAction Stop
        }
    } catch {
        # Best-effort log rotation if file is momentarily locked.
    }
}

function Invoke-SentaiBuild {
    $npmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
    if (-not $npmCmd) { $npmCmd = Get-Command npm -ErrorAction SilentlyContinue }
    if (-not $npmCmd) { return $false }

    for ($attempt = 1; $attempt -le 2; $attempt++) {
        Rotate-SentaiLog -PathToLog $LogFile
        Rotate-SentaiLog -PathToLog $ErrLogFile
        $proc = Start-Process -FilePath $npmCmd.Source `
            -ArgumentList @("run", "build") `
            -WorkingDirectory $RootDir `
            -WindowStyle Hidden `
            -RedirectStandardOutput $LogFile `
            -RedirectStandardError $ErrLogFile `
            -Wait `
            -PassThru
        if ($proc -and $proc.ExitCode -eq 0 -and (Test-Path -LiteralPath $BuildIdFile)) {
            return $true
        }
        Start-Sleep -Milliseconds 500
    }
    return $false
}

function Start-ManagedServer {
    param(
        [string]$NodeExe,
        [string]$ServerPath,
        [int]$ListenPort,
        [string]$ListenHost
    )
    if (-not (Test-Path -LiteralPath $DataDir)) {
        New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
    }
    Rotate-SentaiLog -PathToLog $LogFile
    Rotate-SentaiLog -PathToLog $ErrLogFile

    $prevNodeEnv = $env:NODE_ENV
    $prevDataDir = $env:SENTAI_DATA_DIR
    $env:NODE_ENV = "production"
    $env:SENTAI_DATA_DIR = $DataDir

    $nodeArgs = @(
        "`"$ServerPath`"",
        "--port", "$ListenPort",
        "--host", "$ListenHost"
    )
    try {
        return Start-Process -FilePath $NodeExe `
            -ArgumentList $nodeArgs `
            -WorkingDirectory $RootDir `
            -WindowStyle Hidden `
            -RedirectStandardOutput $LogFile `
            -RedirectStandardError $ErrLogFile `
            -PassThru
    } finally {
        if ($null -eq $prevNodeEnv) {
            Remove-Item Env:NODE_ENV -ErrorAction SilentlyContinue
        } else {
            $env:NODE_ENV = $prevNodeEnv
        }
        if ($null -eq $prevDataDir) {
            Remove-Item Env:SENTAI_DATA_DIR -ErrorAction SilentlyContinue
        } else {
            $env:SENTAI_DATA_DIR = $prevDataDir
        }
    }
}

function Wait-SentaiHealth {
    param(
        [int]$CheckPort,
        [int]$TimeoutSeconds = 30
    )
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        if ($script:managedProc -and $script:managedProc.HasExited) { return $null }
        $health = Test-SentaiHealth -CheckPort $CheckPort
        if ($health -and ((-not $script:managedProc) -or ($null -ne $health.pid -and [int]$health.pid -eq [int]$script:managedProc.Id))) {
            return $health
        }
        Start-Sleep -Milliseconds 400
    }
    return $null
}

function Show-TrayBalloon {
    param(
        [string]$Message,
        [string]$Title = "Sentai Studio",
        [string]$Level = "Info",
        [int]$TimeoutMs = 4000
    )
    if (-not $script:tray) { return }
    $iconType = switch ($Level) {
        "Warning" { [System.Windows.Forms.ToolTipIcon]::Warning }
        "Error" { [System.Windows.Forms.ToolTipIcon]::Error }
        default { [System.Windows.Forms.ToolTipIcon]::Info }
    }
    $script:tray.ShowBalloonTip($TimeoutMs, $Title, $Message, $iconType)
}

function Restart-ManagedServer {
    param(
        [string]$NodeExe,
        [string]$TargetHost
    )
    Stop-SentaiProcess -PathToPid $PidFile -ManagedProc $script:managedProc -OnlyManagedPid
    $script:managedProc = Start-ManagedServer -NodeExe $NodeExe -ServerPath $ServerScript -ListenPort $Port -ListenHost $TargetHost
    $health = Wait-SentaiHealth -CheckPort $Port -TimeoutSeconds 30
    return ($null -ne $health)
}

# Headless -Status mode (no WinForms, no Mutex)
if ($Status) {
    $health = Test-SentaiHealth -CheckPort $Port
    $rec = Read-SentaiPidRecord -PathToPid $PidFile
    $pidAliveOnPort = $false
    $reportedPid = $null
    if ($rec -and $rec.port -eq $Port) {
        $pObj = Get-Process -Id $rec.pid -ErrorAction SilentlyContinue
        if ($pObj -and $pObj.ProcessName -eq "node") {
            $pidAliveOnPort = $true
            $reportedPid = $rec.pid
        }
    }
    if ($health -and $health.pid) {
        $reportedPid = [int]$health.pid
    }
    $isRunning = [bool](($null -ne $health) -or $pidAliveOnPort)
    $activePort = if ($health -and $health.port) { [int]$health.port } else { $Port }
    if (-not $isRunning) { $reportedPid = $null }
    $payload = [ordered]@{
        running = $isRunning
        pid = $reportedPid
        port = $activePort
        url = "http://localhost:$activePort"
    }
    Write-Output ($payload | ConvertTo-Json -Compress)
    exit 0
}

# Headless -Stop mode (no WinForms, no Mutex)
if ($Stop) {
    Stop-SentaiProcess -PathToPid $PidFile
    exit 0
}

# Single-instance tray mutex per port
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, "Local\SentaiStudioTray_$Port", [ref]$createdNew)
if (-not $createdNew) {
    if (-not $NoOpen) {
        Start-Process "http://localhost:$Port"
    }
    $mutex.Dispose()
    exit 0
}

try {
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    [System.Windows.Forms.Application]::EnableVisualStyles()

    if (-not (Test-Path -LiteralPath $DataDir)) {
        New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
    }
    Rotate-SentaiLog -PathToLog $LogFile
    Rotate-SentaiLog -PathToLog $ErrLogFile

    $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
    if (-not $nodeCmd) {
        [System.Windows.Forms.MessageBox]::Show(
            "Không tìm thấy Node.js trong PATH. Vui lòng cài đặt Node.js >= 20.9.",
            "Sentai Studio",
            [System.Windows.Forms.MessageBoxButtons]::OK,
            [System.Windows.Forms.MessageBoxIcon]::Error
        ) | Out-Null
        exit 1
    }

    $nodeExe = $nodeCmd.Source
    $nodeVerText = (& $nodeExe -p "process.versions.node" 2>$null | Out-String).Trim()
    $verParts = $nodeVerText -split "\."
    $maj = 0
    $min = 0
    if ($verParts.Count -ge 2) {
        [void][int]::TryParse($verParts[0], [ref]$maj)
        [void][int]::TryParse($verParts[1], [ref]$min)
    }
    if ($maj -lt 20 -or ($maj -eq 20 -and $min -lt 9)) {
        [System.Windows.Forms.MessageBox]::Show(
            "Phát hiện Node.js $nodeVerText. Sentai Studio yêu cầu Node.js >= 20.9.",
            "Sentai Studio",
            [System.Windows.Forms.MessageBoxButtons]::OK,
            [System.Windows.Forms.MessageBoxIcon]::Error
        ) | Out-Null
        exit 1
    }

    # Prepare System Tray icon and Vietnamese context menu
    $script:tray = New-Object System.Windows.Forms.NotifyIcon
    if (Test-Path -LiteralPath $IconPath) {
        try {
            $script:customIcon = New-Object System.Drawing.Icon($IconPath)
            $script:tray.Icon = $script:customIcon
        } catch {
            $script:tray.Icon = [System.Drawing.SystemIcons]::Application
        }
    } else {
        $script:tray.Icon = [System.Drawing.SystemIcons]::Application
    }
    $script:tray.Text = "Sentai Studio - Đang khởi động..."
    $script:tray.Visible = $true

    $script:menu = New-Object System.Windows.Forms.ContextMenuStrip

    $openItem = New-Object System.Windows.Forms.ToolStripMenuItem("Mở Sentai Studio (localhost:$Port)")
    $openItem.Font = New-Object System.Drawing.Font($openItem.Font, [System.Drawing.FontStyle]::Bold)
    $openItem.add_Click({
        Start-Process "http://localhost:$Port"
    })
    [void]$script:menu.Items.Add($openItem)

    $script:lanItem = New-Object System.Windows.Forms.ToolStripMenuItem("Chế độ LAN / Điện thoại")
    $script:lanItem.Checked = ($script:currentHost -eq "0.0.0.0")
    $script:lanItem.add_Click({
        $script:lanItem.Enabled = $false
        $script:restartItem.Enabled = $false
        try {
            $targetHost = if ($script:currentHost -eq "0.0.0.0") { "127.0.0.1" } else { "0.0.0.0" }
            $ok = Restart-ManagedServer -NodeExe $nodeExe -TargetHost $targetHost
            if ($ok) {
                $script:currentHost = $targetHost
                $script:lanItem.Checked = ($targetHost -eq "0.0.0.0")
                if ($targetHost -eq "0.0.0.0") {
                    Show-TrayBalloon -Message "Đã bật chế độ LAN (0.0.0.0:$Port). Hãy đặt mã PIN trên http://localhost:$Port trước khi mở từ điện thoại." -Level "Warning" -TimeoutMs 6000
                } else {
                    Show-TrayBalloon -Message "Đã chuyển về chế độ nội bộ (127.0.0.1:$Port)."
                }
            } else {
                Show-TrayBalloon -Message "Không thể khởi động lại Server. Hãy kiểm tra sentai.log và sentai.err.log." -Level "Error"
            }
        } finally {
            $script:lanItem.Enabled = $true
            $script:restartItem.Enabled = $true
        }
    })
    [void]$script:menu.Items.Add($script:lanItem)

    $script:restartItem = New-Object System.Windows.Forms.ToolStripMenuItem("Khởi động lại Server")
    $script:restartItem.add_Click({
        $script:lanItem.Enabled = $false
        $script:restartItem.Enabled = $false
        try {
            $ok = Restart-ManagedServer -NodeExe $NodeExe -TargetHost $script:currentHost
            if ($ok) {
                Show-TrayBalloon -Message "Đã khởi động lại Sentai Studio tại http://localhost:$Port."
            } else {
                Show-TrayBalloon -Message "Khởi động lại thất bại. Hãy mở sentai.log và sentai.err.log để xem chi tiết." -Level "Error"
            }
        } finally {
            $script:lanItem.Enabled = $true
            $script:restartItem.Enabled = $true
        }
    })
    [void]$script:menu.Items.Add($script:restartItem)

    $logItem = New-Object System.Windows.Forms.ToolStripMenuItem("Xem nhật ký (sentai.log)")
    $logItem.add_Click({
        if (-not (Test-Path -LiteralPath $DataDir)) {
            New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
        }
        if (-not (Test-Path -LiteralPath $LogFile)) {
            [System.IO.File]::WriteAllText($LogFile, "", [System.Text.Encoding]::UTF8)
        }
        Start-Process -FilePath "notepad.exe" -ArgumentList "`"$LogFile`""
    })
    [void]$script:menu.Items.Add($logItem)

    $script:startupItem = New-Object System.Windows.Forms.ToolStripMenuItem("Tự khởi động cùng Windows")
    $script:startupItem.Checked = (Test-Path -LiteralPath $StartupShortcutPath)
    $script:startupItem.add_Click({
        try {
            if (Test-Path -LiteralPath $StartupShortcutPath) {
                & $InstallShortcutsScript -Startup -Remove
                Show-TrayBalloon -Message "Đã tắt tự khởi động cùng Windows."
            } else {
                & $InstallShortcutsScript -Startup
                Show-TrayBalloon -Message "Đã bật tự khởi động cùng Windows."
            }
            $script:startupItem.Checked = (Test-Path -LiteralPath $StartupShortcutPath)
        } catch {
            Show-TrayBalloon -Message "Không thể cập nhật shortcut khởi động: $($_.Exception.Message)" -Level "Error"
        }
    })
    [void]$script:menu.Items.Add($script:startupItem)

    [void]$script:menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))

    $exitItem = New-Object System.Windows.Forms.ToolStripMenuItem("Thoát Sentai Studio")
    $exitItem.add_Click({
        if ($script:tray) { $script:tray.Visible = $false }
        [System.Windows.Forms.Application]::Exit()
    })
    [void]$script:menu.Items.Add($exitItem)

    $script:tray.ContextMenuStrip = $script:menu
    $script:tray.add_DoubleClick({
        Start-Process "http://localhost:$Port"
    })

    # Ensure production build exists (with 1 automatic retry)
    if (-not (Test-Path -LiteralPath $BuildIdFile)) {
        Show-TrayBalloon -Message "Đang tạo bản build production lần đầu..."
        $built = Invoke-SentaiBuild
        if (-not $built) {
            [System.Windows.Forms.MessageBox]::Show(
                "Build production thất bại. Vui lòng kiểm tra $LogFile và $ErrLogFile.",
                "Sentai Studio",
                [System.Windows.Forms.MessageBoxButtons]::OK,
                [System.Windows.Forms.MessageBoxIcon]::Error
            ) | Out-Null
            exit 1
        }
    }

    # Start managed server process cleanly
    $script:managedProc = Start-ManagedServer -NodeExe $nodeExe -ServerPath $ServerScript -ListenPort $Port -ListenHost $script:currentHost
    $health = Wait-SentaiHealth -CheckPort $Port -TimeoutSeconds 30
    if (-not $health) {
        [System.Windows.Forms.MessageBox]::Show(
            "Không thể khởi động Sentai Studio trên cổng $Port. Vui lòng xem $LogFile và $ErrLogFile.",
            "Sentai Studio",
            [System.Windows.Forms.MessageBoxButtons]::OK,
            [System.Windows.Forms.MessageBoxIcon]::Error
        ) | Out-Null
        exit 1
    }

    $trayLabel = "Sentai Studio (localhost:$Port)"
    $script:tray.Text = if ($trayLabel.Length -gt 63) { $trayLabel.Substring(0, 63) } else { $trayLabel }
    Show-TrayBalloon -Message "Sentai Studio đã sẵn sàng tại http://localhost:$Port"

    if (-not $NoOpen) {
        Start-Process "http://localhost:$Port"
    }

    [System.Windows.Forms.Application]::Run()
} finally {
    Stop-SentaiProcess -PathToPid $PidFile -ManagedProc $script:managedProc -OnlyManagedPid
    if ($script:tray) {
        $script:tray.Visible = $false
        $script:tray.Dispose()
    }
    if ($script:menu) {
        $script:menu.Dispose()
    }
    if ($script:customIcon) {
        $script:customIcon.Dispose()
    }
    if ($mutex) {
        if ($createdNew) {
            try { $mutex.ReleaseMutex() } catch { }
        }
        $mutex.Dispose()
    }
}
