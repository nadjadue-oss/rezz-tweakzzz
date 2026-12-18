'use strict';
// Applies, checks and undoes tweaks. Keeps a snapshot of every original value
// so Undo restores what the user's PC actually had.

const fs = require('fs');
const path = require('path');
const reg = require('./registry');
const { TWEAKS, CATEGORIES } = require('./tweaks');

function friendly(err) {
  const msg = String((err && err.message) || err || 'Unknown error').trim();
  if (/access is denied|denied access/i.test(msg)) return 'Windows denied access. Run Rezz Tweaks as Administrator.';
  return msg.split(/\r?\n/)[0];
}

function createEngine({ runner, userDataDir, isAdmin, hw, demo }) {
  const ctx = { run: runner, ps: runner.ps, isAdmin, hw, demo };
  const stateFile = path.join(userDataDir, 'state.json');
  const activityFile = path.join(userDataDir, 'activity.json');

  fs.mkdirSync(userDataDir, { recursive: true });

  // ---- tiny JSON stores -------------------------------------------------------
  function readJson(file, fallback) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      return fallback;
    }
  }
  function writeJson(file, data) {
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
  }
  const store = readJson(stateFile, { backups: {}, oneshot: {} });
  store.backups = store.backups || {};
  store.oneshot = store.oneshot || {};
  const activity = readJson(activityFile, []);
  const save = () => writeJson(stateFile, store);

  function log(entry) {
    activity.unshift({ t: Date.now(), ...entry });
    if (activity.length > 300) activity.length = 300;
    try {
      writeJson(activityFile, activity);
    } catch (e) {
      /* logging must never break a tweak */
    }
  }

  const byId = (id) => {
    const t = TWEAKS.find((x) => x.id === id);
    if (!t) throw new Error('Unknown tweak: ' + id);
    return t;
  };

  async function entriesOf(t) {
    if (typeof t.registry === 'function') return t.registry(ctx);
    return t.registry || [];
  }

  function support(t) {
    if (t.minBuild && hw.build && hw.build < t.minBuild) {
      return { supported: false, reason: `Needs Windows build ${t.minBuild} or newer.` };
    }
    return { supported: true };
  }

  // ---- state ------------------------------------------------------------------
  async function stateOf(t) {
    if (t.oneShot) return { state: 'oneshot', supported: true };
    const sup = support(t);
    if (!sup.supported) return { state: 'none', ...sup };
    if (t.check) {
      const c = await t.check(ctx);
      return { state: c.state, supported: c.supported !== false, reason: c.reason };
    }
    const entries = await entriesOf(t);
    if (!entries.length) return { state: 'none', supported: false, reason: 'No active network adapters found.' };
    const cur = await Promise.all(entries.map((e) => reg.get(ctx.run, e.key, e.name)));
    const hits = entries.filter((e, i) => reg.matches(cur[i], e)).length;
    return { state: hits === entries.length ? 'applied' : hits ? 'partial' : 'none', supported: true };
  }

  function describe(t, entries) {
    if (t.changes) return t.changes;
    return (entries || []).map((e) => `${e.key}\\${e.name} = ${e.value}`);
  }

  async function view(t) {
    const st = await stateOf(t);
    let details = t.changes;
    if (!details) {
      const entries = typeof t.registry === 'function' ? [] : t.registry || [];
      details = describe(t, entries);
    }
    const rec = t.recommend(hw);
    return {
      id: t.id,
      category: t.category,
      name: t.name,
      short: t.short,
      long: t.long,
      warning: t.warning || null,
      gains: t.gains || [],
      impact: t.impact || 1,
      risk: t.risk || 'safe',
      admin: !!t.admin,
      restart: t.restart || null,
      advanced: !!t.advanced,
      oneShot: !!t.oneShot,
      details,
      recommended: { ok: !!rec.ok, reason: rec.reason },
      state: st.state,
      supported: st.supported,
      unsupportedReason: st.reason || null,
      lastRun: t.oneShot ? store.oneshot[t.id] || null : null,
      hasBackup: !!store.backups[t.id],
    };
  }

  async function pool(items, size, fn) {
    const out = new Array(items.length);
    let i = 0;
    await Promise.all(
      Array.from({ length: Math.min(size, items.length) }, async () => {
        while (i < items.length) {
          const n = i++;
          out[n] = await fn(items[n]);
        }
      })
    );
    return out;
  }

  async function listTweaks() {
    return pool(TWEAKS, 5, view);
  }

  // ---- apply / revert ---------------------------------------------------------
  function needAdmin(t) {
    return t.admin && !isAdmin ? 'Needs Administrator rights. Restart Rezz Tweaks as admin.' : null;
  }

  async function snapshot(entries) {
    const out = [];
    for (const e of entries) {
      const cur = await reg.get(ctx.run, e.key, e.name);
      out.push({ key: e.key, name: e.name, exists: cur.exists, type: cur.type, data: cur.data });
    }
    return out;
  }

  async function restoreEntries(rows) {
    for (const r of rows) {
      if (r.exists) await reg.set(ctx.run, r.key, r.name, r.type, r.data);
      else await reg.del(ctx.run, r.key, r.name);
    }
  }

  async function apply(id) {
    const t = byId(id);
    const result = { id, name: t.name, ok: false, message: '', restart: t.restart || null };
    try {
      const denied = needAdmin(t);
      if (denied) throw new Error(denied);
      const sup = await stateOf(t);
      if (!sup.supported) throw new Error(sup.reason || 'Not supported on this PC.');

      if (t.oneShot) {
        const r = await t.apply(ctx);
        store.oneshot[id] = { t: Date.now(), message: r.message };
        save();
        result.ok = true;
        result.message = r.message;
      } else if (sup.state === 'applied') {
        result.ok = true;
        result.message = 'Already applied';
      } else if (t.apply) {
        const extra = await t.apply(ctx);
        if (!store.backups[id]) store.backups[id] = { t: Date.now(), extra: extra || {} };
        save();
        result.ok = true;
        result.message = 'Applied';
      } else {
        const entries = await entriesOf(t);
        const before = await snapshot(entries);
        const createdBackup = !store.backups[id];
        if (createdBackup) {
          store.backups[id] = { t: Date.now(), rows: before };
          save();
        }
        const written = [];
        try {
          for (const e of entries) {
            await reg.set(ctx.run, e.key, e.name, e.type, e.value);
            written.push(e);
          }
        } catch (err) {
          // Roll back what we wrote so we never leave a half-applied tweak.
          const undo = before.filter((b) => written.some((w) => w.key === b.key && w.name === b.name));
          await restoreEntries(undo).catch(() => {});
          if (createdBackup) {
            delete store.backups[id];
            save();
          }
          throw err;
        }
        if (t.after) await t.after(ctx, 'apply').catch(() => {});
        result.ok = true;
        result.message = 'Applied';
      }
    } catch (err) {
      result.ok = false;
      result.message = friendly(err);
    }
    log({ action: 'apply', id, name: t.name, ok: result.ok, message: result.message });
    return result;
  }

  async function revert(id) {
    const t = byId(id);
    const result = { id, name: t.name, ok: false, message: '', restart: t.restart || null };
    try {
      if (t.oneShot) throw new Error('This one-time action cannot be undone.');
      const denied = needAdmin(t);
      if (denied) throw new Error(denied);
      const backup = store.backups[id];

      if (t.revert) {
        await t.revert(ctx, backup && backup.extra);
      } else {
        const entries = await entriesOf(t);
        let rows;
        if (backup && backup.rows) {
          rows = backup.rows;
        } else {
          // No snapshot (applied outside the app): fall back to Windows defaults.
          rows = entries.map((e) => ({
            key: e.key,
            name: e.name,
            exists: e.def !== undefined,
            type: e.type,
            data: e.def,
          }));
        }
        await restoreEntries(rows);
        if (t.after) await t.after(ctx, 'revert').catch(() => {});
      }
      delete store.backups[id];
      save();
      result.ok = true;
      result.message = 'Restored original setting';
    } catch (err) {
      result.message = friendly(err);
    }
    log({ action: 'revert', id, name: t.name, ok: result.ok, message: result.message });
    return result;
  }

  // ---- batches ----------------------------------------------------------------
  async function plan() {
    const all = await listTweaks();
    const items = [];
    const skipped = [];
    for (const t of all) {
      if (t.advanced) {
        skipped.push({ id: t.id, name: t.name, reason: 'Advanced: opt-in only.' });
      } else if (!t.supported) {
        skipped.push({ id: t.id, name: t.name, reason: t.unsupportedReason || 'Not supported on this PC.' });
      } else if (!t.recommended.ok) {
        skipped.push({ id: t.id, name: t.name, reason: t.recommended.reason });
      } else if (t.state === 'applied') {
        skipped.push({ id: t.id, name: t.name, reason: 'Already applied.' });
      } else {
        items.push({ id: t.id, name: t.name, short: t.short, restart: t.restart, risk: t.risk });
      }
    }
    return { items, skipped };
  }

  async function applyMany(ids, onProgress = () => {}) {
    const results = [];
    for (let i = 0; i < ids.length; i++) {
      const t = byId(ids[i]);
      onProgress({ type: 'start', id: t.id, name: t.name, index: i, total: ids.length });
      const r = await apply(t.id);
      results.push(r);
      onProgress({ type: 'done', id: t.id, name: t.name, index: i, total: ids.length, ok: r.ok, message: r.message });
    }
    log({
      action: 'apply-all',
      name: 'Apply All',
      ok: results.every((r) => r.ok),
      message: `${results.filter((r) => r.ok).length} of ${results.length} tweaks applied`,
    });
    return results;
  }

  async function revertAll(onProgress = () => {}) {
    const all = await listTweaks();
    // Only undo what this app changed (we hold the original values for those).
    const targets = all.filter((t) => !t.oneShot && t.hasBackup);
    const results = [];
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      onProgress({ type: 'start', id: t.id, name: t.name, index: i, total: targets.length });
      const r = await revert(t.id);
      results.push(r);
      onProgress({ type: 'done', id: t.id, name: t.name, index: i, total: targets.length, ok: r.ok, message: r.message });
    }
    log({
      action: 'undo-all',
      name: 'Undo all',
      ok: results.every((r) => r.ok),
      message: `${results.filter((r) => r.ok).length} of ${results.length} tweaks restored`,
    });
    return results;
  }

  async function createRestorePoint() {
    if (demo) {
      await new Promise((r) => setTimeout(r, 600));
      log({ action: 'restore-point', name: 'Restore point', ok: true, message: 'Created (demo)' });
      return { ok: true, message: 'Restore point created.' };
    }
    const script = `
$k = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\SystemRestore'
$old = (Get-ItemProperty -Path $k -Name SystemRestorePointCreationFrequency -ErrorAction SilentlyContinue).SystemRestorePointCreationFrequency
Set-ItemProperty -Path $k -Name SystemRestorePointCreationFrequency -Value 0 -Type DWord
try {
  Checkpoint-Computer -Description 'Rezz Tweaks - before changes' -RestorePointType 'MODIFY_SETTINGS' -WarningAction Stop
} finally {
  if ($null -eq $old) { Remove-ItemProperty -Path $k -Name SystemRestorePointCreationFrequency -ErrorAction SilentlyContinue }
  else { Set-ItemProperty -Path $k -Name SystemRestorePointCreationFrequency -Value $old -Type DWord }
}`;
    const r = await ctx.ps(script, { timeout: 180000 });
    const ok = r.code === 0;
    const message = ok
      ? 'Restore point created.'
      : /disabled|turned off/i.test(r.stderr)
      ? 'System Protection is off, so Windows cannot make a restore point. Rezz Tweaks will still keep its own undo data.'
      : 'Could not create a restore point (' + (r.stderr.split(/\r?\n/)[0] || 'unknown error') + '). Rezz Tweaks will still keep its own undo data.';
    log({ action: 'restore-point', name: 'Restore point', ok, message });
    return { ok, message };
  }

  return {
    categories: CATEGORIES,
    listTweaks,
    apply,
    revert,
    plan,
    applyMany,
    revertAll,
    createRestorePoint,
    getActivity: () => activity.slice(),
    clearActivity: () => {
      activity.length = 0;
      writeJson(activityFile, activity);
    },
    stateDir: userDataDir,
  };
}

module.exports = { createEngine };
