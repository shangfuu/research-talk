# Explicit opt-in only. Use a dedicated, unobstructed 16:9 presentation display.
param([string]$Deck, [string]$Destination)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class ShowWindow {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr handle, out Rect bounds);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
'@
[void][ShowWindow]::SetProcessDPIAware()
$plan = Get-Content -LiteralPath (Join-Path $Destination 'clicks.json') -Encoding UTF8 -Raw | ConvertFrom-Json
$app = New-Object -ComObject PowerPoint.Application
$previousSecurity = $app.AutomationSecurity
try {
    $app.AutomationSecurity = 3
    $presentation = $app.Presentations.Open($Deck, -1, 0, 0)
    $settings = $presentation.SlideShowSettings
    $settings.AdvanceMode = 1
    $settings.ShowType = 1
    $settings.ShowWithAnimation = -1
    $show = $settings.Run()
    Start-Sleep -Seconds 2
    $index = 0
    foreach ($entry in $plan) {
        if ($entry.step -gt 0) { $show.View.Next() }
        elseif ($index -gt 0) { $show.View.GotoSlide([int]$entry.page, -1) }
        Start-Sleep -Milliseconds ([int]($entry.wait * 1000) + 400)
        $handle = [IntPtr]$show.HWND
        $bounds = New-Object ShowWindow+Rect
        if ($show.View.Slide.SlideIndex -ne $entry.page -or
            [ShowWindow]::GetForegroundWindow() -ne $handle -or
            ![ShowWindow]::GetWindowRect($handle, [ref]$bounds)) { throw 'Unexpected page or presentation lost focus' }
        $width = $bounds.Right - $bounds.Left
        $height = $bounds.Bottom - $bounds.Top
        if ([Math]::Abs($width/$height - 16/9) -gt 0.02) { throw 'Use a 16:9 presentation display' }
        $image = New-Object Drawing.Bitmap($width, $height)
        $graphics = [Drawing.Graphics]::FromImage($image)
        try {
            $graphics.CopyFromScreen($bounds.Left, $bounds.Top, 0, 0, $image.Size)
            $image.Save((Join-Path $Destination "player-$index.png"), [Drawing.Imaging.ImageFormat]::Png)
        } finally { $graphics.Dispose(); $image.Dispose() }
        $index++
    }
    @{player='PowerPoint';version="PowerPoint $($app.Version) build $($app.Build)"} |
        ConvertTo-Json | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $Destination 'player.json')
} finally {
    $app.AutomationSecurity = $previousSecurity
    if ($show) { $show.View.Exit() }
    if ($presentation) { $presentation.Close() }
}
