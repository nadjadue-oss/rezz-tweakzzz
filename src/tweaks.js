'use strict';
// Every tweak Rezz Tweaks knows about.
//
// Registry tweaks are declarative: list the values to write plus the Windows
// default (`def`, undefined = value did not exist). The engine snapshots the
// real original values before applying, so "Undo" restores what *your* PC had.
//
// Custom tweaks (power plan, powercfg settings, temp cleanup) provide
// check / apply / revert functions instead.

const reg = require('./registry');

const CATEGORIES = [
  { id: 'gaming', name: 'Gaming' },
  { id: 'input', name: 'Input lag' },
  { id: 'power', name: 'Power' },
  { id: 'network', name: 'Network' },
  { id: 'system', name: 'System' },
  { id: 'cleanup', name: 'Cleanup' },
];

const dword = (key, name, value, def) => ({ key, name, type: 'REG_DWORD', value, def });
const sz = (key, name, value, def) => ({ key, name, type: 'REG_SZ', value, def });

const yes = (reason) => ({ ok: true, reason });
const no = (reason) => ({ ok: false, reason });

// ---- powercfg helpers --------------------------------------------------------

const GUID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
const ULTIMATE = 'e9a42b02-d5df-448d-aa00-03f14749eb61';
const HIGH_PERF = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c';

async function activeScheme(run) {
  const r = await run('powercfg', ['/getactivescheme']);
  const m = r.stdout.match(GUID);
  if (r.code !== 0 || !m) throw new Error('Could not read the active power plan.');
  return { guid: m[1].toLowerCase(), text: r.stdout.trim() };
}

// Reads AC/DC index of one power setting. Output labels are localized, so we
// only trust the last two hex numbers (AC then DC), which is locale-proof.
async function powerSetting(run, sub, setting) {
  const r = await run('powercfg', ['/qh', 'SCHEME_CURRENT', sub, setting]);
  const hex = (r.stdout.match(/0x[0-9a-f]{8}/gi) || []).map((h) => parseInt(h, 16));
  if (r.code !== 0 || hex.length < 2) throw new Error('This PC does not expose that power setting.');
  return { ac: hex[hex.length - 2], dc: hex[hex.length - 1] };
}

async function setAc(run, sub, setting, value) {
  let r = await run('powercfg', ['/setacvalueindex', 'SCHEME_CURRENT', sub, setting, String(value)]);
  if (r.code !== 0) throw new Error(r.stderr.trim() || 'powercfg could not change that setting.');
  r = await run('powercfg', ['/setactive', 'SCHEME_CURRENT']);
  if (r.code !== 0) throw new Error(r.stderr.trim() || 'powercfg could not re-activate the plan.');
}

function powerSettingTweak({ sub, setting, target }) {
  return {
    async check({ run }) {
      try {
        const cur = await powerSetting(run, sub, setting);
        return { state: cur.ac === target ? 'applied' : 'none' };
      } catch (e) {
        return { state: 'none', supported: false, reason: 'Not available on this PC.' };
      }
    },
    async apply({ run }) {
      const cur = await powerSetting(run, sub, setting);
      await setAc(run, sub, setting, target);
      return { previousAc: cur.ac };
    },
    async revert({ run }, extra) {
      const prev = extra && typeof extra.previousAc === 'number' ? extra.previousAc : 1;
      await setAc(run, sub, setting, prev);
    },
  };
}

// ---- temp cleanup ------------------------------------------------------------

const fsp = require('fs').promises;
const path = require('path');
const os = require('os');

async function wipeDir(dir) {
  let freed = 0;
  let removed = 0;
  let entries = [];
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch (e) {
    return { freed, removed };
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    try {
      if (entry.isDirectory() && !entry.isSymbolicLink()) {
        const sub = await wipeDir(full);
        freed += sub.freed;
        removed += sub.removed;
        await fsp.rmdir(full).catch(() => {});
      } else {
        const st = await fsp.lstat(full);
        await fsp.unlink(full);
        freed += st.size;
        removed += 1;
      }
    } catch (e) {
      // In use or protected: leave it alone.
    }
  }
  return { freed, removed };
}

function fmtBytes(n) {
  if (n >= 1024 ** 3) return (n / 1024 ** 3).toFixed(2) + ' GB';
  if (n >= 1024 ** 2) return (n / 1024 ** 2).toFixed(0) + ' MB';
  return Math.max(1, Math.round(n / 1024)) + ' KB';
}

// ---- the list ----------------------------------------------------------------

const TWEAKS = [
  // ======================= GAMING =======================
  {
    id: 'game-mode',
    category: 'gaming',
    name: 'Turn on Windows Game Mode',
    short: 'Tells Windows to prioritise your game and pause background updates while you play.',
    long: 'Game Mode stops Windows Update from installing drivers or notifying you mid-game and gives the foreground game more CPU/GPU attention.',
    gains: ['fps', 'stutter'],
    impact: 1,
    risk: 'safe',
    registry: [
      dword('HKCU\\Software\\Microsoft\\GameBar', 'AllowAutoGameMode', 1),
      dword('HKCU\\Software\\Microsoft\\GameBar', 'AutoGameModeEnabled', 1),
    ],
    recommend: () => yes('Helps every game and has no downside.'),
  },
  {
    id: 'game-dvr',
    category: 'gaming',
    name: 'Turn off background game recording',
    short: 'Stops Xbox Game DVR from capturing in the background while you play.',
    long: 'Background capture reserves GPU encoder time and memory even when you never use it. Turning it off removes that constant overhead. Manual clips with other tools (OBS, ShadowPlay, ReLive) are unaffected.',
    gains: ['fps', 'stutter'],
    impact: 2,
    risk: 'safe',
    registry: [
      dword('HKCU\\System\\GameConfigStore', 'GameDVR_Enabled', 0, 1),
      dword('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR', 'AppCaptureEnabled', 0, 1),
    ],
    recommend: () => yes('Frees GPU/encoder overhead on any gaming PC.'),
  },
  {
    id: 'hags',
    category: 'gaming',
    name: 'Hardware-accelerated GPU scheduling',
    short: 'Lets your graphics card manage its own memory queue, which can cut latency and is required for DLSS Frame Generation.',
    long: 'Moves GPU scheduling from the CPU to the GPU. Works best on modern NVIDIA (GTX 10-series and newer) and AMD (RX 5000 and newer) cards with current drivers.',
    gains: ['latency', 'fps'],
    impact: 2,
    risk: 'low',
    admin: true,
    restart: 'restart',
    minBuild: 19041,
    registry: [dword('HKLM\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers', 'HwSchMode', 2, 1)],
    recommend: (hw) => {
      const n = hw.gpuName || '';
      if (hw.gpuVendor === 'nvidia' && /RTX|GTX\s?1\d{3}|GTX\s?16\d{2}|TITAN/i.test(n))
        return yes('Your NVIDIA GPU supports it, and Frame Generation needs it.');
      if (hw.gpuVendor === 'amd' && /RX\s?\d{4}|Radeon\s?(RX|VII|Pro)/i.test(n) && !/RX\s?[4-5]\d{2}\b/i.test(n))
        return yes('Your AMD GPU supports it.');
      return no('Your GPU is older or integrated, so this may cause instability.');
    },
  },
  {
    id: 'mmcss-games',
    category: 'gaming',
    name: 'Prioritise games in the Windows scheduler',
    short: 'Raises the CPU, GPU and disk priority of the "Games" task and removes network throttling.',
    long: 'Adjusts the Multimedia Class Scheduler so games get first pick of CPU time, and switches off the packet-per-millisecond throttle that Windows applies for media playback.',
    gains: ['fps', 'stutter', 'network'],
    impact: 2,
    risk: 'low',
    admin: true,
    registry: (() => {
      const sys = 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile';
      const games = sys + '\\Tasks\\Games';
      return [
        dword(sys, 'NetworkThrottlingIndex', 4294967295, 10),
        dword(sys, 'SystemResponsiveness', 10, 20),
        dword(games, 'GPU Priority', 8, 8),
        dword(games, 'Priority', 6, 2),
        sz(games, 'Scheduling Category', 'High', 'Medium'),
        sz(games, 'SFIO Priority', 'High', 'Normal'),
      ];
    })(),
    recommend: () => yes('Safe scheduler hints that benefit all games.'),
  },
  {
    id: 'priority-separation',
    category: 'gaming',
    name: 'Favour the foreground app',
    short: 'Gives the window you are using (your game) longer, more consistent CPU time slices.',
    long: 'Sets Win32PrioritySeparation to 0x26 (38): short, fixed quantums with the strongest foreground boost. A small but harmless win on CPUs with 4+ cores.',
    gains: ['latency', 'stutter'],
    impact: 1,
    risk: 'low',
    admin: true,
    registry: [dword('HKLM\\SYSTEM\\CurrentControlSet\\Control\\PriorityControl', 'Win32PrioritySeparation', 38, 2)],
    recommend: (hw) =>
      hw.cores >= 4 ? yes('Your CPU has enough cores to benefit.') : no('Better left alone on CPUs with fewer than 4 cores.'),
  },
  {
    id: 'fullscreen-opt',
    category: 'gaming',
    name: 'Disable fullscreen optimisations (global)',
    short: 'Forces true exclusive fullscreen for older DirectX 9/11 games. Can lower input lag in some titles.',
    long: 'Windows fullscreen optimisations help most modern games. Turn this off only if a specific game feels laggy in fullscreen. It is opt-in and not part of Apply All.',
    gains: ['latency'],
    impact: 1,
    risk: 'low',
    advanced: true,
    registry: [
      dword('HKCU\\System\\GameConfigStore', 'GameDVR_FSEBehaviorMode', 2),
      dword('HKCU\\System\\GameConfigStore', 'GameDVR_HonorUserFSEBehaviorMode', 1),
      dword('HKCU\\System\\GameConfigStore', 'GameDVR_FSEBehavior', 2),
      dword('HKCU\\System\\GameConfigStore', 'GameDVR_DXGIHonorFSEWindowsCompatible', 1),
    ],
    recommend: () => no('Mixed results: only worth trying if a game feels laggy.'),
  },

  // ======================= INPUT LAG =======================
  {
    id: 'mouse-accel',
    category: 'input',
    name: 'Turn off mouse acceleration',
    short: 'Disables "Enhance pointer precision" so your aim is 1:1 and consistent.',
    long: 'Windows pointer acceleration changes how far the cursor moves depending on how fast you swipe, which wrecks muscle memory in shooters. Takes effect immediately.',
    gains: ['latency'],
    impact: 3,
    risk: 'safe',
    registry: [
      sz('HKCU\\Control Panel\\Mouse', 'MouseSpeed', '0', '1'),
      sz('HKCU\\Control Panel\\Mouse', 'MouseThreshold1', '0', '6'),
      sz('HKCU\\Control Panel\\Mouse', 'MouseThreshold2', '0', '10'),
    ],
    async after({ ps, run }) {
      const vals = [];
      for (const n of ['MouseSpeed', 'MouseThreshold1', 'MouseThreshold2']) {
        const v = await reg.get(run, 'HKCU\\Control Panel\\Mouse', n);
        vals.push(parseInt(v.data, 10) || 0);
      }
      await ps(
        "Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public static class RezzMouse { [DllImport(\"user32.dll\", SetLastError=true)] public static extern bool SystemParametersInfo(int a, int b, int[] c, int d); }'\n" +
          `[void][RezzMouse]::SystemParametersInfo(4, 0, [int[]]@(${vals.join(',')}), 3)`
      );
    },
    recommend: () => yes('Consistent aim, and nearly every competitive player turns it off.'),
  },
  {
    id: 'sticky-keys',
    category: 'input',
    name: 'Stop Sticky Keys pop-ups',
    short: 'Disables the Shift-x5 and Filter Keys shortcuts that minimise your game with a dialog.',
    long: 'Mashing Shift or holding a key during a fight can trigger accessibility pop-ups that alt-tab you out of the game. This turns the keyboard shortcuts off (the features stay available in Settings).',
    gains: ['stutter'],
    impact: 2,
    risk: 'safe',
    restart: 'signout',
    registry: [
      sz('HKCU\\Control Panel\\Accessibility\\StickyKeys', 'Flags', '506', '510'),
      sz('HKCU\\Control Panel\\Accessibility\\Keyboard Response', 'Flags', '122', '126'),
      sz('HKCU\\Control Panel\\Accessibility\\ToggleKeys', 'Flags', '58', '62'),
    ],
    recommend: () => yes('Prevents game-breaking pop-ups.'),
  },
  {
    id: 'usb-suspend',
    category: 'input',
    name: 'Keep USB devices awake',
    short: 'Disables USB selective suspend so your mouse, keyboard and controller never nap mid-game.',
    long: 'Windows can power down idle USB ports to save energy, which sometimes causes a missed click or a wake-up hitch. Applies while plugged in (AC power).',
    gains: ['latency', 'stutter'],
    impact: 1,
    risk: 'safe',
    ...powerSettingTweak({
      sub: '2a737441-1930-4402-8d77-b2bebba308a3',
      setting: '48e6b7a6-50f5-4782-a5d4-53bb8f07e226',
      target: 0,
    }),
    changes: ['Power plan > USB settings > USB selective suspend (plugged in) = Disabled'],
    recommend: () => yes('Prevents peripheral wake-up hitches. Only affects plugged-in power.'),
  },
  {
    id: 'key-repeat',
    category: 'input',
    name: 'Faster key repeat',
    short: 'Shortens the delay before a held key repeats and sets the fastest repeat rate.',
    long: 'Useful for movement-heavy games and menus. Purely a preference, so it is not included in Apply All.',
    gains: ['latency'],
    impact: 1,
    risk: 'safe',
    advanced: true,
    restart: 'signout',
    registry: [
      sz('HKCU\\Control Panel\\Keyboard', 'KeyboardDelay', '0', '1'),
      sz('HKCU\\Control Panel\\Keyboard', 'KeyboardSpeed', '31', '31'),
    ],
    recommend: () => no('A personal preference.'),
  },

  // ======================= POWER =======================
  {
    id: 'ultimate-performance',
    category: 'power',
    name: 'Ultimate Performance power plan',
    short: 'Stops CPU cores from down-clocking or parking, so every frame gets full speed instantly.',
    long: 'Creates and activates the hidden Ultimate Performance plan (falls back to High Performance). Your previous plan is remembered and restored on Undo. Uses more power and runs warmer, so it is off by default on laptops.',
    gains: ['fps', 'latency', 'stutter'],
    impact: 3,
    risk: 'low',
    admin: true,
    changes: ['Duplicates the Ultimate Performance power scheme and makes it the active plan'],
    async check({ run }) {
      try {
        const a = await activeScheme(run);
        const on = /rezz tweaks/i.test(a.text) || a.guid === HIGH_PERF || a.guid === ULTIMATE;
        return { state: on ? 'applied' : 'none' };
      } catch (e) {
        return { state: 'none', supported: false, reason: 'Could not read power plans.' };
      }
    },
    async apply({ run }) {
      const prev = await activeScheme(run);
      let created = null;
      let r = await run('powercfg', ['-duplicatescheme', ULTIMATE]);
      const m = r.stdout.match(GUID);
      if (r.code === 0 && m) {
        created = m[1].toLowerCase();
        await run('powercfg', ['-changename', created, 'Rezz Tweaks - Ultimate Performance']);
        r = await run('powercfg', ['-setactive', created]);
      } else {
        r = await run('powercfg', ['-setactive', HIGH_PERF]);
      }
      if (r.code !== 0) {
        if (created) await run('powercfg', ['-delete', created]);
        throw new Error('This PC does not allow high-performance power plans (Modern Standby laptops often block them).');
      }
      return { previous: prev.guid, created };
    },
    async revert({ run }, extra) {
      const prev = extra && extra.previous;
      if (prev) await run('powercfg', ['-setactive', prev]);
      else await run('powercfg', ['-setactive', 'SCHEME_BALANCED']);
      if (extra && extra.created) await run('powercfg', ['-delete', extra.created]);
    },
    recommend: (hw) =>
      hw.isLaptop
        ? no('Laptop detected: drains the battery. Turn on manually when plugged in.')
        : yes('Desktop PC: no battery to worry about, so full speed on demand is free performance.'),
  },
  {
    id: 'pcie-aspm',
    category: 'power',
    name: 'Turn off PCIe power saving',
    short: 'Keeps the link to your GPU and NVMe drive at full speed instead of napping between frames.',
    long: 'PCI Express Active State Power Management saves a little power by idling the bus. Disabling it removes tiny wake-up delays. Applies while plugged in.',
    gains: ['latency', 'stutter'],
    impact: 1,
    risk: 'low',
    ...powerSettingTweak({
      sub: '501a4d13-42af-4429-9fd1-a8218c268e20',
      setting: 'ee12f906-d277-404b-b6da-e5fa1a576df5',
      target: 0,
    }),
    changes: ['Power plan > PCI Express > Link State Power Management (plugged in) = Off'],
    recommend: (hw) =>
      hw.isLaptop ? no('Laptop detected: leave bus power saving on.') : yes('Desktop PC: nothing to save by napping the bus.'),
  },

  // ======================= NETWORK =======================
  {
    id: 'delivery-optimization',
    category: 'network',
    name: 'Stop Windows uploading updates to others',
    short: 'Turns off peer-to-peer Windows Update sharing that eats upload bandwidth while you play online.',
    long: 'Delivery Optimization can use your upload bandwidth to send update files to other PCs, causing ping spikes. This switches it to plain downloads from Microsoft only.',
    gains: ['network'],
    impact: 2,
    risk: 'safe',
    admin: true,
    registry: [dword('HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\DeliveryOptimization', 'DODownloadMode', 0)],
    recommend: () => yes('Avoids upload spikes that raise ping in online games.'),
  },
  {
    id: 'nagle',
    category: 'network',
    name: 'Disable Nagle\u2019s algorithm',
    short: 'Sends small TCP packets immediately instead of batching them. Helps a few TCP-based games (MMOs, some older titles).',
    long: 'Most modern shooters use UDP and see no change. Sets TcpAckFrequency and TCPNoDelay on every active network adapter. Opt-in only.',
    gains: ['network'],
    impact: 1,
    risk: 'low',
    admin: true,
    advanced: true,
    restart: 'restart',
    changes: ['TcpAckFrequency = 1 and TCPNoDelay = 1 on each active network adapter'],
    registry: async ({ run }) => {
      const base = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters\\Interfaces';
      const out = [];
      for (const key of await reg.subkeys(run, base)) {
        const vals = await reg.values(run, key);
        const ip = vals.find((v) => /^(dhcp)?ipaddress$/i.test(v.name));
        if (ip && /\d/.test(String(ip.data)) && !/^0\.0\.0\.0/.test(String(ip.data))) {
          out.push(dword(key, 'TcpAckFrequency', 1));
          out.push(dword(key, 'TCPNoDelay', 1));
        }
      }
      return out;
    },
    recommend: () => no('Only helps a handful of TCP-based games.'),
  },

  // ======================= SYSTEM =======================
  {
    id: 'background-apps',
    category: 'system',
    name: 'Block background apps',
    short: 'Prevents Store apps from running quietly in the background and eating CPU and RAM.',
    long: 'Stops apps like Mail, News and Weather from refreshing while you play. Desktop programs (Discord, Steam, etc.) are not affected.',
    gains: ['ram', 'fps'],
    impact: 2,
    risk: 'low',
    restart: 'signout',
    registry: [
      dword('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\BackgroundAccessApplications', 'GlobalUserDisabled', 1, 0),
      dword('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Search', 'BackgroundAppGlobalToggle', 0, 1),
    ],
    recommend: (hw) =>
      hw.ramGB && hw.ramGB <= 16
        ? yes(`You have ${hw.ramGB} GB of RAM, so every background app counts.`)
        : no(`${hw.ramGB} GB of RAM is plenty: little to gain.`),
  },
  {
    id: 'visual-effects',
    category: 'system',
    name: 'Lighter Windows visuals',
    short: 'Turns off transparency and window animations to free a little GPU and memory.',
    long: 'Disables the acrylic/transparency effect, minimise/maximise animation and taskbar animations. Most noticeable on integrated graphics and low-RAM PCs.',
    gains: ['fps', 'ram'],
    impact: 1,
    risk: 'safe',
    restart: 'signout',
    registry: [
      dword('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', 'EnableTransparency', 0, 1),
      sz('HKCU\\Control Panel\\Desktop\\WindowMetrics', 'MinAnimate', '0', '1'),
      dword('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', 'TaskbarAnimations', 0, 1),
    ],
    recommend: (hw) =>
      hw.ramGB <= 8 || !hw.hasDiscreteGpu
        ? yes('Weaker graphics or little RAM: every bit helps.')
        : no('Your PC has plenty of headroom, so effects cost almost nothing.'),
  },
  {
    id: 'diagtrack',
    category: 'system',
    name: 'Turn off telemetry service',
    short: 'Stops the "Connected User Experiences and Telemetry" service from collecting and uploading in the background.',
    long: 'Disables DiagTrack, which periodically uses CPU, disk and network. Windows keeps working normally; Microsoft just receives less diagnostic data.',
    gains: ['stutter', 'network'],
    impact: 1,
    risk: 'low',
    admin: true,
    registry: [dword('HKLM\\SYSTEM\\CurrentControlSet\\Services\\DiagTrack', 'Start', 4, 2)],
    async after({ run }, mode) {
      await run('net', [mode === 'apply' ? 'stop' : 'start', 'DiagTrack']);
    },
    recommend: () => yes('Removes a periodic background task.'),
  },
  {
    id: 'sysmain',
    category: 'system',
    name: 'Turn off SysMain (Superfetch)',
    short: 'Stops Windows preloading apps into RAM and hammering your drive in the background.',
    long: 'On SSDs and NVMe drives SysMain gives almost no benefit and can cause disk spikes. On hard drives it actually helps, so Apply All skips it there.',
    gains: ['stutter', 'storage'],
    impact: 1,
    risk: 'low',
    admin: true,
    registry: [dword('HKLM\\SYSTEM\\CurrentControlSet\\Services\\SysMain', 'Start', 4, 2)],
    async after({ run }, mode) {
      await run('net', [mode === 'apply' ? 'stop' : 'start', 'SysMain']);
    },
    recommend: (hw) =>
      hw.systemDisk === 'SSD' || hw.systemDisk === 'NVMe'
        ? yes(`Windows is on an ${hw.systemDisk}: preloading is pointless.`)
        : no(
            hw.systemDisk === 'HDD'
              ? 'Windows is on a hard drive, where SysMain genuinely helps.'
              : 'Could not confirm your drive is an SSD.'
          ),
  },
  {
    id: 'vbs-off',
    category: 'system',
    name: 'Turn off Memory Integrity (VBS)',
    short: 'Can give a noticeable FPS boost on some CPUs, but it lowers Windows\u2019 protection against kernel malware.',
    long: 'Virtualization-based security costs a few percent of performance on many systems. Disabling it is a genuine security trade-off, so it is opt-in only and never part of Apply All.',
    warning:
      'This weakens a Windows security feature (Memory Integrity / Core Isolation). Only do this on a PC you use mainly for games, and only if you understand the trade-off. You can undo it any time.',
    gains: ['fps'],
    impact: 2,
    risk: 'high',
    admin: true,
    advanced: true,
    restart: 'restart',
    registry: [dword('HKLM\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard\\Scenarios\\HypervisorEnforcedCodeIntegrity', 'Enabled', 0, 1)],
    recommend: () => no('A security trade-off: your call, never automatic.'),
  },

  // ======================= CLEANUP =======================
  {
    id: 'clean-temp',
    category: 'cleanup',
    name: 'Clear temporary files',
    short: 'Deletes junk from your Temp folders to free disk space and shrink install-time clutter.',
    long: 'Only touches your user Temp folder and C:\\Windows\\Temp. Files that are currently in use are skipped. This is a one-time action and cannot be undone (it is only junk).',
    gains: ['storage'],
    impact: 1,
    risk: 'safe',
    oneShot: true,
    changes: ['Deletes files inside %TEMP% and %SystemRoot%\\Temp (locked files are skipped)'],
    async apply({ demo }) {
      if (demo) return { message: 'Freed 842 MB (demo)' };
      const roots = [os.tmpdir(), path.join(process.env.SystemRoot || 'C:\\Windows', 'Temp')];
      let freed = 0;
      let removed = 0;
      for (const root of roots) {
        // Safety net: only ever wipe a folder literally named "Temp".
        if (path.basename(root).toLowerCase() !== 'temp') continue;
        const r = await wipeDir(root);
        freed += r.freed;
        removed += r.removed;
      }
      return { message: `Freed ${fmtBytes(freed)} (${removed} files)` };
    },
    recommend: () => yes('Quick, safe housekeeping.'),
  },
];

module.exports = { TWEAKS, CATEGORIES };
