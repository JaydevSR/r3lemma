# Opt-in smoke test for Explorer. Restrict all actions to this run's unique test directory.
param([Parameter(Mandatory)][string]$TemporaryRoot, [Parameter(Mandatory)][string]$Target)
$ErrorActionPreference = 'Stop'
$root = Get-Item -LiteralPath $TemporaryRoot
$item = Get-Item -LiteralPath $Target
if ($root.Parent.FullName -ne [IO.Path]::GetTempPath().TrimEnd('\') -or
    $root.Name -notlike 'r3lemma-ui-*' -or
    !$item.FullName.StartsWith($root.FullName + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Expected a disposable desktop test location'
}
$folder = if ($item.PSIsContainer) { $item.FullName } else { $item.DirectoryName }
$shell = New-Object -ComObject Shell.Application
$deadline = [DateTime]::UtcNow.AddSeconds(8)
do {
    foreach ($window in $shell.Windows()) {
        try {
            if ($window.Document.Folder.Self.Path -ne $folder) { continue }
            if (!$item.PSIsContainer -and $window.Document.SelectedItems().Item(0).Path -ne $item.FullName) {
                continue
            }
            # Do not close windows shared with other Explorer tabs.
            if (@($shell.Windows() | Where-Object { $_.HWND -eq $window.HWND }).Count -eq 1 -and
                $window.Document.Folder.Self.Path -eq $folder) {
                $window.Quit()
            }
            exit 0
        } catch {
            # Explorer may still be creating this view.
        }
    }
    Start-Sleep -Milliseconds 100
} while ([DateTime]::UtcNow -lt $deadline)
throw 'Explorer did not show the requested test destination'
