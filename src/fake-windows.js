'use strict';
// A tiny in-memory imitation of the Windows commands Rezz Tweaks calls
// (reg, powercfg, net, shutdown, whoami, a few PowerShell scripts).
// It powers --demo mode on macOS/Linux and the automated tests.

const crypto = require('crypto');

const HIVES = [
  ['hkey_local_machine', 'hklm'],
  ['hkey_current_user', 'hkcu'],
];
const norm = (key) => {
  let k = key.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
  for (const [long, short] of HIVES) if (k.startsWith(long)) k = short + k.slice(long.length);
  return k;
};
const pretty = (k) =>
  k.replace(/^hklm/, 'HKEY_LOCAL_MACHINE').replace(/^hkcu/, 'HKEY_CURRENT_USER');

const SEED = [
  ['HKCU\\Software\\Microsoft\\GameBar', 'AllowAutoGameMode', 'REG_DWORD', 1],
  ['HKCU\\Software\\Microsoft\\GameBar', 'AutoGameModeEnabled', 'REG_DWORD', 1],
  ['HKCU\\System\\GameConfigStore', 'GameDVR_Enabled', 'REG_DWORD', 1],
  ['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR', 'AppCaptureEnabled', 'REG_DWORD', 1],
  ['HKLM\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers', 'HwSchMode', 'REG_DWORD', 1],
  ['HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile', 'NetworkThrottlingIndex', 'REG_DWORD', 10],
  ['HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile', 'SystemResponsiveness', 'REG_DWORD', 20],
  ['HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile\\Tasks\\Games', 'GPU Priority', 'REG_DWORD', 8],
  ['HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile\\Tasks\\Games', 'Priority', 'REG_DWORD', 2],
  ['HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile\\Tasks\\Games', 'Scheduling Category', 'REG_SZ', 'Medium'],
  ['HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile\\Tasks\\Games', 'SFIO Priority', 'REG_SZ', 'Normal'],
  ['HKLM\\SYSTEM\\CurrentControlSet\\Control\\PriorityControl', 'Win32PrioritySeparation', 'REG_DWORD', 2],
  ['HKCU\\Control Panel\\Mouse', 'MouseSpeed', 'REG_SZ', '1'],
  ['HKCU\\Control Panel\\Mouse', 'MouseThreshold1', 'REG_SZ', '6'],
  ['HKCU\\Control Panel\\Mouse', 'MouseThreshold2', 'REG_SZ', '10'],
  ['HKCU\\Control Panel\\Accessibility\\StickyKeys', 'Flags', 'REG_SZ', '510'],
  ['HKCU\\Control Panel\\Accessibility\\Keyboard Response', 'Flags', 'REG_SZ', '126'],
  ['HKCU\\Control Panel\\Accessibility\\ToggleKeys', 'Flags', 'REG_SZ', '62'],
  ['HKCU\\Control Panel\\Keyboard', 'KeyboardDelay', 'REG_SZ', '1'],
  ['HKCU\\Control Panel\\Keyboard', 'KeyboardSpeed', 'REG_SZ', '31'],
  ['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\BackgroundAccessApplications', 'GlobalUserDisabled', 'REG_DWORD', 0],
  ['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', 'EnableTransparency', 'REG_DWORD', 1],
  ['HKCU\\Control Panel\\Desktop\\WindowMetrics', 'MinAnimate', 'REG_SZ', '1'],
  ['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', 'TaskbarAnimations', 'REG_DWORD', 1],
  ['HKLM\\SYSTEM\\CurrentControlSet\\Services\\DiagTrack', 'Start', 'REG_DWORD', 2],
  ['HKLM\\SYSTEM\\CurrentControlSet\\Services\\SysMain', 'Start', 'REG_DWORD', 2],
  ['HKLM\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard\\Scenarios\\HypervisorEnforcedCodeIntegrity', 'Enabled', 'REG_DWORD', 1],
  ['HKLM\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters\\Interfaces\\{AAAA-1111}', 'DhcpIPAddress', 'REG_SZ', '192.168.1.42'],
  ['HKLM\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters\\Interfaces\\{BBBB-2222}', 'DhcpIPAddress', 'REG_SZ', '0.0.0.0'],
];

function createFakeWindows({ latency = 0, admin = true, laptop = false } = {}) {
  // key -> Map(lowerName -> {name,type,data})
  const keys = new Map();
  const put = (key, name, type, data) => {
    const k = norm(key);
    if (!keys.has(k)) keys.set(k, new Map());
    keys.get(k).set(name.toLowerCase(), { name, type, data });
  };
  for (const [k, n, t, d] of SEED) put(k, n, t, d);

  const power = {
    schemes: new Map([['381b4222-f694-41f0-9685-ff5bb260df2e', 'Balanced']]),
    active: '381b4222-f694-41f0-9685-ff5bb260df2e',
    settings: new Map([
      ['2a737441-1930-4402-8d77-b2bebba308a3/48e6b7a6-50f5-4782-a5d4-53bb8f07e226', { ac: 1, dc: 1 }],
      ['501a4d13-42af-4429-9fd1-a8218c268e20/ee12f906-d277-404b-b6da-e5fa1a576df5', { ac: 1, dc: 1 }],
    ]),
  };

  const wait = () => (latency ? new Promise((r) => setTimeout(r, latency)) : Promise.resolve());
  const ok = (stdout = '') => ({ code: 0, stdout, stderr: '' });
  const bad = (stderr) => ({ code: 1, stdout: '', stderr });
  const hex = (n) => '0x' + (n >>> 0).toString(16).padStart(8, '0');

  function reg(args) {
    const [verb, rawKey, ...rest] = args;
    const k = norm(rawKey || '');
    const flag = (f) => {
      const i = rest.findIndex((x) => x.toLowerCase() === f);
      return i >= 0 ? rest[i + 1] : undefined;
    };
    if (verb === 'query') {
      const name = flag('/v');
      const vals = keys.get(k);
      if (name !== undefined) {
        const v = vals && vals.get(name.toLowerCase());
        if (!v) return bad('ERROR: The system was unable to find the specified registry key or value.');
        return ok(`\r\n${pretty(k)}\r\n${fmt(v)}\r\n`);
      }
      const subs = [...keys.keys()].filter((x) => x.startsWith(k + '\\'));
      if (!vals && !subs.length) return bad('ERROR: The system was unable to find the specified registry key or value.');
      let out = `\r\n${pretty(k)}\r\n`;
      if (vals) for (const v of vals.values()) out += fmt(v) + '\r\n';
      const direct = new Set(subs.map((s) => k + '\\' + s.slice(k.length + 1).split('\\')[0]));
      for (const s of direct) out += `\r\n${pretty(s)}\r\n`;
      return ok(out);
    }
    if (verb === 'add') {
      const name = flag('/v');
      const type = flag('/t') || 'REG_SZ';
      const data = flag('/d');
      if (!admin && k.startsWith('hklm')) return bad('ERROR: Access is denied.');
      put(rawKey, name, type, type === 'REG_DWORD' ? Number(data) : data);
      return ok('The operation completed successfully.');
    }
    if (verb === 'delete') {
      const name = flag('/v');
      if (!admin && k.startsWith('hklm')) return bad('ERROR: Access is denied.');
      const vals = keys.get(k);
      if (!vals || !vals.delete(name.toLowerCase())) {
        return bad('ERROR: The system was unable to find the specified registry key or value.');
      }
      return ok('The operation completed successfully.');
    }
    return bad('unsupported reg verb');
  }

  function fmt(v) {
    const data = v.type === 'REG_DWORD' ? hex(v.data) : v.data;
    return `    ${v.name}    ${v.type}    ${data}`;
  }

  function powercfg(args) {
    const a = args.map((x) => String(x));
    const verb = a[0].toLowerCase();
    const label = (g) => `Power Scheme GUID: ${g}  (${power.schemes.get(g)})`;
    if (verb === '/getactivescheme') return ok(label(power.active));
    if (verb === '-duplicatescheme') {
      const g = crypto.randomUUID();
      power.schemes.set(g, 'Ultimate Performance');
      return ok(label(g));
    }
    if (verb === '-changename') {
      power.schemes.set(a[1].toLowerCase(), a[2]);
      return ok();
    }
    if (verb === '-setactive' || verb === '/setactive') {
      let g = a[1].toLowerCase();
      if (g === 'scheme_current') return ok();
      if (g === 'scheme_balanced') g = '381b4222-f694-41f0-9685-ff5bb260df2e';
      if (g === '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c' && !power.schemes.has(g)) power.schemes.set(g, 'High performance');
      if (!power.schemes.has(g)) return bad('The power scheme, subgroup or setting specified does not exist.');
      power.active = g;
      return ok();
    }
    if (verb === '-delete' || verb === '/delete') {
      power.schemes.delete(a[1].toLowerCase());
      return ok();
    }
    if (verb === '/setacvalueindex') {
      const s = power.settings.get(`${a[2]}/${a[3]}`.toLowerCase());
      if (!s) return bad('The power scheme, subgroup or setting specified does not exist.');
      s.ac = Number(a[4]);
      return ok();
    }
    if (verb === '/qh') {
      const s = power.settings.get(`${a[2]}/${a[3]}`.toLowerCase());
      if (!s) return bad('The power scheme, subgroup or setting specified does not exist.');
      return ok(
        `Power Scheme GUID: ${power.active}\n  Possible Setting Index: 0x00000000\n  Possible Setting Index: 0x00000001\n` +
          `  Current AC Power Setting Index: ${hex(s.ac)}\n  Current DC Power Setting Index: ${hex(s.dc)}\n`
      );
    }
    return bad('unsupported powercfg verb ' + verb);
  }

  const runner = async (cmd, args = []) => {
    await wait();
    const c = String(cmd).toLowerCase().replace(/\.exe$/, '');
    if (c === 'reg') return reg(args);
    if (c === 'powercfg') return powercfg(args);
    if (c === 'net' || c === 'sc' || c === 'shutdown') return ok();
    if (c === 'whoami') return ok(admin ? 'Mandatory Label\\High Mandatory Level   Label   S-1-16-12288\n' : '');
    return bad('unsupported command ' + cmd);
  };
  runner.ps = async (script) => {
    await wait();
    if (/Checkpoint-Computer/.test(script)) return ok();
    return ok();
  };
  runner.fake = {
    dump: () => {
      const out = {};
      for (const [k, vals] of keys) {
        if (!vals.size) continue; // empty keys carry no state
        out[k] = {};
        for (const v of vals.values()) out[k][v.name] = { type: v.type, data: v.data };
      }
      return JSON.stringify({ reg: out, power: { active: power.active, schemes: [...power.schemes], settings: [...power.settings] } });
    },
    laptop,
  };
  return runner;
}

module.exports = { createFakeWindows };
