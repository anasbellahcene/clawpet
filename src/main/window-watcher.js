// Streams the visible top edges of other desktop windows so the pet can stand
// on them. Electron has no API for other apps' windows, so a long-lived,
// hidden PowerShell process enumerates them through user32/dwmapi (compiled
// C# via Add-Type) and prints a JSON line whenever the layout changes.
// No native Node modules: nothing unsigned to load, works with Smart App Control.
const { spawn } = require('child_process');

const POLL_MS = 250;

const CSHARP = String.raw`
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class ClawPetWindows {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int s);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }

  const int DWMWA_EXTENDED_FRAME_BOUNDS = 9; // physical pixels, without the invisible resize border
  const int DWMWA_CLOAKED = 14;              // hidden UWP windows / other virtual desktops
  const int WS_EX_TOOLWINDOW = 0x80;
  const int WS_EX_TRANSPARENT = 0x20;

  // Output: [[hwnd, left, right, top, windowLeft], ...] in physical screen pixels.
  public static string Scan(uint ownPid) {
    var occluders = new List<RECT>();
    var sb = new StringBuilder("[");
    bool first = true;

    EnumWindows((h, l) => {   // top of the z-order first
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      int cloaked;
      if (DwmGetWindowAttribute(h, DWMWA_CLOAKED, out cloaked, 4) == 0 && cloaked != 0) return true;
      uint pid;
      GetWindowThreadProcessId(h, out pid);
      if (pid == ownPid) return true;
      var cls = new StringBuilder(64);
      GetClassName(h, cls, 64);
      string c = cls.ToString();
      if (c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd") return true;
      int ex = GetWindowLong(h, -20);
      if ((ex & WS_EX_TRANSPARENT) != 0) return true;
      RECT r;
      if (DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS, out r, 16) != 0) return true;
      if (r.R - r.L < 40 || r.B - r.T < 40) return true;

      bool candidate = (ex & WS_EX_TOOLWINDOW) == 0 && !IsZoomed(h) && GetWindowTextLength(h) > 0
        && r.R - r.L >= 120 && r.B - r.T >= 80;
      if (candidate) {
        // Keep only the parts of the top edge not covered by windows above it.
        var segs = new List<int[]> { new int[] { r.L, r.R } };
        foreach (var o in occluders) {
          if (o.T > r.T || o.B <= r.T - 8) continue;
          var next = new List<int[]>();
          foreach (var s in segs) {
            if (o.R <= s[0] || o.L >= s[1]) { next.Add(s); continue; }
            if (o.L > s[0]) next.Add(new int[] { s[0], o.L });
            if (o.R < s[1]) next.Add(new int[] { o.R, s[1] });
          }
          segs = next;
        }
        foreach (var s in segs) {
          if (s[1] - s[0] < 40) continue;
          if (!first) sb.Append(',');
          first = false;
          sb.AppendFormat("[{0},{1},{2},{3},{4}]", h.ToInt64(), s[0], s[1], r.T, r.L);
        }
      }
      occluders.Add(r);
      return true;
    }, IntPtr.Zero);

    sb.Append(']');
    return sb.ToString();
  }
}
`;

function buildScript(ownPid) {
  return `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @'
${CSHARP}
'@
$last = ''
$tick = 0
while ($true) {
  $json = [ClawPetWindows]::Scan(${ownPid})
  if ($json -ne $last) {
    [Console]::Out.WriteLine($json)
    [Console]::Out.Flush()
    $last = $json
  }
  $tick++
  if ($tick % 40 -eq 0 -and -not (Get-Process -Id ${ownPid} -ErrorAction SilentlyContinue)) { exit }
  Start-Sleep -Milliseconds ${POLL_MS}
}
`;
}

/**
 * Starts watching. `onUpdate(segments)` receives raw physical-pixel segments
 * `[hwnd, left, right, top, windowLeft]`. Returns a stop() function.
 */
function startWindowWatcher(onUpdate, { log = () => {} } = {}) {
  let child = null;
  let stopped = false;
  let restarts = 0;
  let buffer = '';

  const launch = () => {
    const encoded = Buffer.from(buildScript(process.pid), 'utf16le').toString('base64');
    child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
    );

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      let newline;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line.startsWith('[')) continue;
        try {
          onUpdate(JSON.parse(line));
          restarts = 0;
        } catch (error) {
          log(`bad watcher line: ${error.message}`);
        }
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (data) => {
      if (!data.startsWith('#< CLIXML')) log(`watcher stderr: ${data.trim()}`);
    });

    child.on('error', (error) => log(`watcher failed to start: ${error.message}`));
    child.on('exit', (code) => {
      child = null;
      if (stopped) return;
      onUpdate([]);
      // Back off and retry a few times; the pet just stays on the floor otherwise.
      if (restarts < 3) {
        restarts += 1;
        log(`watcher exited (${code}), restarting`);
        setTimeout(() => !stopped && launch(), 2000 * restarts);
      }
    });
  };

  launch();

  return () => {
    stopped = true;
    if (child) {
      child.kill();
      child = null;
    }
  };
}

module.exports = { startWindowWatcher };
