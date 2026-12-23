param([Parameter(Mandatory)][string]$Installer, [string]$Portable, [switch]$TestUpdate)

# The installer writes per-user shortcuts and uninstall entries. Exercise it
# only on disposable hosted runners, away from a developer's real projects.
$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
    throw 'Run this test on a fresh GitHub-hosted Windows runner.'
}
$dir = Join-Path $env:LOCALAPPDATA 'r3lemma'
$link = Join-Path ([Environment]::GetFolderPath('Programs')) 'r3lemma.lnk'
if ((Test-Path -LiteralPath $dir) -or (Test-Path -LiteralPath $link)) {
    throw 'An existing installation was found.'
}
Get-FileHash -LiteralPath $Installer | Format-List
$setup = Start-Process -FilePath (Resolve-Path -LiteralPath $Installer).Path -ArgumentList '/S' -Wait -PassThru -WindowStyle Hidden
if ($setup.ExitCode) { throw "Install failed with exit code $($setup.ExitCode)" }
$exe = Join-Path $dir 'r3lemma.exe'
$required = @(
    $link, $exe, "$dir/LICENSE", "$dir/RUST-NOTICES.txt", "$dir/uninstall.exe",
    "$dir/docs/guide.md", "$dir/experiments/finite-size/brief.md", "$dir/experiments/finite-size/measurements.csv",
    "$dir/skills/initialize-research-project/SKILL.md", "$dir/skills/r3lemma-handoff/SKILL.md",
    "$dir/skills/r3lemma-handoff/example.md"
)
foreach ($file in $required) {
    if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing $file" }
}
if (Get-ChildItem -LiteralPath $dir -Recurse -Force | Where-Object { $_.Name -match 'walkthrough|^\.scratch$|^comments\.json$' }) {
    throw 'Unexpected developer review material in installer.'
}
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
if ($shortcut.TargetPath -ne $exe) { throw "Unexpected shortcut target $($shortcut.TargetPath)" }
Write-Output 'Installed for the current user and verified the Start menu shortcut.'

function Test-R3lemmaLaunch {
    param([string]$Executable, [string]$Label)
    # The UI calls list_projects on startup. A new SQLite registry confirms that
    # the WebView and the native backend have communicated.
    $env:R3LEMMA_DATA = Join-Path $env:RUNNER_TEMP "$Label-registry"
    $env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $env:RUNNER_TEMP "$Label-profile"
    $db = Join-Path $env:R3LEMMA_DATA 'registry.sqlite3'
    if (Test-Path -LiteralPath $db) { throw 'Test registry already exists.' }
    $app = Start-Process -FilePath $Executable -WorkingDirectory (Split-Path -Parent $Executable) -PassThru -WindowStyle Hidden
    try {
        $deadline = (Get-Date).AddSeconds(60)
        while ((Get-Date) -lt $deadline) {
            if ($app.HasExited) { throw "App closed during startup with code $($app.ExitCode)" }
            if ((Get-Item -LiteralPath $db -ErrorAction SilentlyContinue).Length -gt 0) { break }
            Start-Sleep -Milliseconds 500
        }
        if (!(Test-Path -LiteralPath $db) -or (Get-Item -LiteralPath $db).Length -eq 0) {
            Get-Process -Name msedgewebview2 -ErrorAction SilentlyContinue | Select-Object ProcessName, Id
            throw "The $Label app did not initialize its registry."
        }
        Write-Output "The $Label app opened its project registry."
    } finally {
        if (!$app.HasExited) {
            if (!$app.CloseMainWindow() -or !$app.WaitForExit(10000)) { $app.Kill(); $app.WaitForExit() }
        }
    }
}
Test-R3lemmaLaunch -Executable $exe -Label 'installed'
if ($TestUpdate) {
    # Exercise the same quiet handoff as the updater, using this runner's
    # installed copy and the same signed candidate. Never wait on its child tree.
    $handoff = Start-Process -FilePath (Resolve-Path -LiteralPath $Installer).Path -ArgumentList '/S /UPDATE /R /ARGS' -PassThru -WindowStyle Hidden
    if (!$handoff.WaitForExit(60000) -or $handoff.ExitCode -ne 0) { throw 'Quiet update failed.' }
    # A process can expose a window before the workspace is ready. Identify
    # the app by its native menu and send Close to that specific window.
    $windowTest = Join-Path $PSScriptRoot '../tests/desktop-window.ps1'
    $deadline = (Get-Date).AddSeconds(60)
    $ready = $false
    do {
        $restarted = Get-Process -Name r3lemma -ErrorAction SilentlyContinue |
            Where-Object { $_.Path -eq $exe -and $_.MainWindowHandle -ne 0 } |
            Select-Object -First 1
        if ($restarted) {
            try {
                $bar = & $windowTest -AppId $restarted.Id -Operation bar | ConvertFrom-Json
                $help = $bar.items | Where-Object title -eq 'Help'
                $ready = [bool]($help.children | Where-Object { $_.title -like 'Check for updates*' -and $_.enabled })
            } catch {
                if ($_.Exception.Message -ne 'No r3lemma test window') { throw }
            }
            if ($ready) { break }
        }
        Start-Sleep -Milliseconds 500
    } while ((Get-Date) -lt $deadline)
    if (!$ready) { throw 'The updated app did not reopen its workspace with the update menu.' }
    Write-Output 'The updated workspace reopened with Help > Check for updates.'
    $closed = & $windowTest -AppId $restarted.Id -Operation close | ConvertFrom-Json
    if (!$closed -or !$restarted.WaitForExit(30000)) { throw 'The updated window did not close.' }
    Write-Output 'Verified silent update and automatic restart.'
}
# Test the destructive option in a disposable account using a sentinel in
# the same directory as local projects. Never use a real project for this.
$sentinelFolder = Join-Path $env:LOCALAPPDATA 'org.r3lemma.workspace/projects/installer-check'
New-Item -ItemType Directory -Path $sentinelFolder -ErrorAction Stop | Out-Null
$sentinel = Join-Path $sentinelFolder 'project.sqlite3'
Set-Content -LiteralPath $sentinel -Value 'preserve this project' -NoNewline
$uninstall = Start-Process -FilePath "$dir/uninstall.exe" -ArgumentList '/S /DELETEAPPDATA' -Wait -PassThru -WindowStyle Hidden
if ($uninstall.ExitCode) { throw 'Uninstall failed' }
if (!(Test-Path -LiteralPath $sentinel) -or (Get-Content -LiteralPath $sentinel -Raw) -ne 'preserve this project') {
    throw 'Uninstall removed local research data.'
}
if ((Test-Path -LiteralPath $exe) -or (Test-Path -LiteralPath $link)) {
    throw 'Uninstall left the app or its Start menu shortcut behind.'
}
Write-Output 'Removed the app and its shortcut.'

if ($Portable) {
    Get-FileHash -LiteralPath $Portable | Format-List
    $extracted = Join-Path $env:RUNNER_TEMP 'portable'
    if (Test-Path -LiteralPath $extracted) { throw 'Portable test folder already exists.' }
    Expand-Archive -LiteralPath $Portable -DestinationPath $extracted
    Test-R3lemmaLaunch -Executable (Join-Path $extracted 'r3lemma.exe') -Label 'portable'
}
