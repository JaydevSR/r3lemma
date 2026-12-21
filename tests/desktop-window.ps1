# Inspect only the isolated desktop test process. Native menus live outside the webview.
param(
    [Parameter(Mandatory)][int]$AppId,
    [ValidateSet('bar','popup','command','close','systemClose','systemMenu','place','maximize','minimize','restore','bounds','cancelPicker')][string]$Operation,
    [int]$Index = -1,
    [int]$Subindex = -1
)
$ErrorActionPreference = 'Stop'
Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class NativeWindow {
    public delegate bool Visit(IntPtr h, IntPtr param);
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Rect bounds);
    [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int cmd);
    [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int height, bool repaint);
    [DllImport("user32.dll")] public static extern IntPtr GetMenu(IntPtr h);
    [DllImport("user32.dll")] public static extern IntPtr GetSystemMenu(IntPtr h, bool revert);
    [DllImport("user32.dll")] public static extern IntPtr GetSubMenu(IntPtr menu, int index);
    [DllImport("user32.dll")] public static extern int GetMenuItemCount(IntPtr menu);
    [DllImport("user32.dll")] public static extern uint GetMenuItemID(IntPtr menu, int index);
    [DllImport("user32.dll")] public static extern uint GetMenuState(IntPtr menu, uint index, uint flags);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetMenuString(IntPtr menu, uint index, StringBuilder text, int len, uint flags);
    [DllImport("user32.dll")] static extern bool EnumThreadWindows(uint tid, Visit visit, IntPtr arg);
    [DllImport("user32.dll")] static extern bool EnumWindows(Visit visit, IntPtr arg);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder buf, int size);
    public static IntPtr Workspace(uint pid) {
        IntPtr found = IntPtr.Zero;
        EnumWindows(delegate(IntPtr h, IntPtr arg) {
            uint owner;
            GetWindowThreadProcessId(h, out owner);
            if (owner == pid) {
                var name = new StringBuilder(100);
                GetWindowText(h, name, 100);
                if (name.ToString() == "r3lemma" && GetMenu(h) != IntPtr.Zero) found = h;
            }
            return found == IntPtr.Zero;
        }, IntPtr.Zero);
        return found;
    }
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr p);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder buf, int size);
    [DllImport("user32.dll")] static extern IntPtr SendMessageW(IntPtr h, int msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr h, int msg, int w, int l);
    public static IntPtr ProjectPicker(uint pid) {
        IntPtr found = IntPtr.Zero;
        EnumWindows(delegate(IntPtr h, IntPtr arg) {
            uint owner;
            GetWindowThreadProcessId(h, out owner);
            if (owner == pid) {
                var name = new StringBuilder(100);
                var title = new StringBuilder(100);
                GetClassName(h, name, 100);
                GetWindowText(h, title, 100);
                if (name.ToString() == "#32770" && (title.ToString() == "Choose a project folder" || title.ToString() == "Choose text files" || title.ToString() == "Read one PDF locally" || title.ToString() == "Save finding review")) found = h;
            }
            return found == IntPtr.Zero;
        }, IntPtr.Zero);
        return found;
    }
    public static IntPtr Popup(IntPtr hwnd) {
        IntPtr found = IntPtr.Zero;
        EnumThreadWindows(GetWindowThreadProcessId(hwnd, IntPtr.Zero), delegate(IntPtr h, IntPtr p) {
            var name = new StringBuilder(100);
            GetClassName(h, name, 100);
            if(name.ToString() == "#32768") found = SendMessageW(h, 0x1e1, IntPtr.Zero, IntPtr.Zero);
            return found == IntPtr.Zero;
        }, IntPtr.Zero);
        return found;
    }
}
'@
$window = [NativeWindow]::Workspace($AppId)
if ($window -eq [IntPtr]::Zero) { throw 'No r3lemma test window' }
function Read-Menu([IntPtr]$Menu) {
    for ($i = 0; $i -lt [NativeWindow]::GetMenuItemCount($Menu); $i++) {
        $str = [System.Text.StringBuilder]::new(200)
        $null = [NativeWindow]::GetMenuString($Menu, $i, $str, 200, 1024)
        $flags = [NativeWindow]::GetMenuState($Menu, $i, 1024)
        $sub = [NativeWindow]::GetSubMenu($Menu, $i)
        [ordered]@{
            title = $str.ToString().Replace('&','')
            enabled = ($flags -band 3) -eq 0
            checked = ($flags -band 8) -ne 0
            children = @(if ($sub -ne [IntPtr]::Zero) { Read-Menu $sub })
        }
    }
}
$result = switch ($Operation) {
    'bar' { @{ items = @(Read-Menu ([NativeWindow]::GetMenu($window))) } }
    'systemMenu' {
        $menu = [NativeWindow]::GetSystemMenu($window, $false)
        @{ commands = @(for ($i = 0; $i -lt [NativeWindow]::GetMenuItemCount($menu); $i++) {
            [NativeWindow]::GetMenuItemID($menu, $i)
        }) }
    }
    'command' {
        $sub = [NativeWindow]::GetSubMenu([NativeWindow]::GetMenu($window), $Index)
        $command = [NativeWindow]::GetMenuItemID($sub, $Subindex)
        if (($command -eq 0) -or ($command -gt 65535)) { throw 'Invalid menu item' }
        [NativeWindow]::PostMessageW($window, 0x111, $command, 0)
    }
    'popup' {
        $menu = [NativeWindow]::Popup($window)
        $list = @(Read-Menu $menu)
        if ($menu -ne [IntPtr]::Zero) {
            if ($Index -ge 0) {
                for ($i = 0; $i -le $Index; $i++) { $null = [NativeWindow]::PostMessageW($window,0x100,40,0) }
                $null = [NativeWindow]::PostMessageW($window,0x100,13,0)
            } else {
                $null = [NativeWindow]::PostMessageW($window,0x100,27,0)
            }
        }
        @{ items = $list }
    }
    'cancelPicker' {
        $limit = [DateTime]::UtcNow.AddSeconds(6)
        do {
            $picker = [NativeWindow]::ProjectPicker($AppId)
            if ($picker -ne [IntPtr]::Zero) { break }
            Start-Sleep -Milliseconds 100
        } while ([DateTime]::UtcNow -lt $limit)
        if ($picker -eq [IntPtr]::Zero) { throw 'No supported file picker in the test process' }
        [NativeWindow]::PostMessageW($picker,0x10,0,0)
    }
    'close' { [NativeWindow]::PostMessageW($window,0x10,0,0) }
    # WM_SYSCOMMAND / SC_CLOSE is the system menu and Alt+F4 close route.
    'systemClose' { [NativeWindow]::PostMessageW($window,0x112,0xF060,0) }
    'place' { [NativeWindow]::MoveWindow($window, 50, 45, 995, 680, $true) }
    'maximize' { [NativeWindow]::ShowWindowAsync($window, 3) }
    'minimize' { [NativeWindow]::ShowWindowAsync($window, 6) }
    'restore' { [NativeWindow]::ShowWindowAsync($window, 9) }
    'bounds' {
        $rect = [NativeWindow+Rect]::new()
        $null = [NativeWindow]::GetWindowRect($window, [ref]$rect)
        @{ bounds=$rect; maximized=[NativeWindow]::IsZoomed($window); minimized=[NativeWindow]::IsIconic($window) }
    }
}
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
ConvertTo-Json -InputObject $result -Depth 6 -Compress
