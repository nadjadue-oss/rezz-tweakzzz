'use strict';
// Registry helpers built on reg.exe (fast, no PowerShell start-up cost).

const LINE = /^\s+(.+?)\s{4}(REG_[A-Z_]+)(?:\s{4}(.*))?$/;

function normalize(type, raw) {
  raw = (raw || '').trim();
  if (type === 'REG_DWORD' || type === 'REG_QWORD') {
    const n = parseInt(raw, 16);
    return Number.isNaN(n) ? raw : n;
  }
  if (type === 'REG_BINARY') return raw.toLowerCase();
  return raw;
}

function parseValues(stdout) {
  const out = [];
  for (const line of stdout.split(/\r?\n/)) {
    const m = line.match(LINE);
    if (m) out.push({ name: m[1], type: m[2], data: normalize(m[2], m[3]) });
  }
  return out;
}

async function get(run, key, name) {
  const r = await run('reg', ['query', key, '/v', name]);
  if (r.code !== 0) return { exists: false };
  const hit = parseValues(r.stdout).find((v) => v.name.toLowerCase() === name.toLowerCase());
  if (!hit) return { exists: false };
  return { exists: true, type: hit.type, data: hit.data };
}

async function set(run, key, name, type, data) {
  const r = await run('reg', ['add', key, '/v', name, '/t', type, '/d', String(data), '/f']);
  if (r.code !== 0) {
    throw new Error(r.stderr.trim().split(/\r?\n/)[0] || `reg add failed for ${name}`);
  }
}

async function del(run, key, name) {
  const r = await run('reg', ['delete', key, '/v', name, '/f']);
  // Exit code 1 + "unable to find" just means it was already gone.
  if (r.code !== 0) {
    const g = await get(run, key, name);
    if (g.exists) throw new Error(r.stderr.trim().split(/\r?\n/)[0] || `reg delete failed for ${name}`);
  }
}

// List immediate subkeys of a key (full paths).
async function subkeys(run, key) {
  const r = await run('reg', ['query', key]);
  if (r.code !== 0) return [];
  const prefix = key.replace(/^HKLM\\/i, 'HKEY_LOCAL_MACHINE\\').replace(/^HKCU\\/i, 'HKEY_CURRENT_USER\\');
  return r.stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.toLowerCase().startsWith(prefix.toLowerCase() + '\\'))
    .map((l) => l.replace(/^HKEY_LOCAL_MACHINE\\/i, 'HKLM\\').replace(/^HKEY_CURRENT_USER\\/i, 'HKCU\\'));
}

async function values(run, key) {
  const r = await run('reg', ['query', key]);
  return r.code === 0 ? parseValues(r.stdout) : [];
}

function matches(current, entry) {
  if (!current || !current.exists) return false;
  if (entry.type === 'REG_DWORD' || entry.type === 'REG_QWORD') {
    return Number(current.data) === Number(entry.value);
  }
  return String(current.data) === String(entry.value);
}

module.exports = { get, set, del, subkeys, values, matches, parseValues };
