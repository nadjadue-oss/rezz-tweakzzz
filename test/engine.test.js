'use strict';
// Runs the real engine against an in-memory fake Windows.  `npm test`

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createFakeWindows } = require('../src/fake-windows');
const { createEngine } = require('../src/engine');
const { demoHardware } = require('../src/hardware');
const { TWEAKS, CATEGORIES } = require('../src/tweaks');

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('  ok   ' + name);
  } catch (e) {
    console.error('  FAIL ' + name + '\n       ' + (e && e.stack ? e.stack : e));
    process.exitCode = 1;
  }
}

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rezz-test-'));
const hw = demoHardware();
const make = (runner, dir, isAdmin = true) =>
  createEngine({ runner, userDataDir: dir || tmpDir(), isAdmin, hw, demo: true });

(async () => {
  console.log('Rezz Tweaks engine tests');

  await test('tweak definitions are well formed', () => {
    const ids = new Set();
    const cats = new Set(CATEGORIES.map((c) => c.id));
    for (const t of TWEAKS) {
      assert(!ids.has(t.id), 'duplicate id ' + t.id);
      ids.add(t.id);
      assert(cats.has(t.category), t.id + ' has unknown category');
      assert(t.name && t.short, t.id + ' needs name and short');
      assert(t.registry || t.apply, t.id + ' needs registry or apply');
      const r = t.recommend(hw);
      assert(typeof r.ok === 'boolean' && r.reason, t.id + ' recommend() must return {ok, reason}');
    }
  });

  await test('every reversible tweak applies, reads back as applied, and undoes to the exact original', async () => {
    const runner = createFakeWindows();
    const engine = make(runner);
    const initial = await engine.listTweaks();
    for (const t of TWEAKS.filter((x) => !x.oneShot)) {
      const before = runner.fake.dump();
      const wasApplied = initial.find((x) => x.id === t.id).state === 'applied';
      const a = await engine.apply(t.id);
      assert(a.ok, `${t.id} apply failed: ${a.message}`);
      const listed = (await engine.listTweaks()).find((x) => x.id === t.id);
      assert.strictEqual(listed.state, 'applied', `${t.id} should read as applied`);
      const r = await engine.revert(t.id);
      assert(r.ok, `${t.id} revert failed: ${r.message}`);
      if (wasApplied) {
        // Applied before Rezz Tweaks ever ran, so there is no snapshot:
        // Undo falls back to the Windows default instead.
        const now = (await engine.listTweaks()).find((x) => x.id === t.id);
        assert.strictEqual(now.state, 'none', `${t.id} should fall back to the Windows default`);
      } else {
        assert.strictEqual(runner.fake.dump(), before, `${t.id} did not restore the original state`);
      }
    }
  });

  await test('applying twice is harmless and keeps the first backup', async () => {
    const runner = createFakeWindows();
    const engine = make(runner);
    const before = runner.fake.dump();
    await engine.apply('mouse-accel');
    const again = await engine.apply('mouse-accel');
    assert(again.ok && /already/i.test(again.message));
    await engine.revert('mouse-accel');
    assert.strictEqual(runner.fake.dump(), before);
  });

  await test('Apply All plan: recommended only, skips advanced, laptop-unfriendly and already-applied', async () => {
    const engine = make(createFakeWindows());
    const plan = await engine.plan();
    const ids = plan.items.map((i) => i.id);
    for (const must of ['game-dvr', 'hags', 'mouse-accel', 'ultimate-performance', 'sysmain', 'clean-temp'])
      assert(ids.includes(must), 'plan should include ' + must);
    for (const mustNot of ['vbs-off', 'nagle', 'fullscreen-opt', 'key-repeat', 'game-mode'])
      assert(!ids.includes(mustNot), 'plan should skip ' + mustNot);
    assert(plan.skipped.find((s) => s.id === 'vbs-off'));
    assert(plan.skipped.find((s) => s.id === 'game-mode' && /already/i.test(s.reason)));
  });

  await test('Apply All then Undo all returns the PC to its original state', async () => {
    const runner = createFakeWindows();
    const engine = make(runner);
    const before = runner.fake.dump();
    const plan = await engine.plan();
    const events = [];
    const results = await engine.applyMany(plan.items.map((i) => i.id), (e) => events.push(e));
    assert(results.every((r) => r.ok), JSON.stringify(results.filter((r) => !r.ok)));
    assert.strictEqual(events.filter((e) => e.type === 'done').length, plan.items.length);
    const after = await engine.listTweaks();
    for (const i of plan.items) {
      const t = after.find((x) => x.id === i.id);
      assert(t.state === 'applied' || t.state === 'oneshot', i.id + ' should be applied');
    }
    const undone = await engine.revertAll();
    assert(undone.every((r) => r.ok));
    assert.strictEqual(runner.fake.dump(), before);
  });

  await test('undo data survives an app restart', async () => {
    const runner = createFakeWindows();
    const dir = tmpDir();
    const before = runner.fake.dump();
    await make(runner, dir).apply('game-dvr');
    const reopened = make(runner, dir);
    const t = (await reopened.listTweaks()).find((x) => x.id === 'game-dvr');
    assert(t.hasBackup && t.state === 'applied');
    await reopened.revert('game-dvr');
    assert.strictEqual(runner.fake.dump(), before);
  });

  await test('without admin rights, HKLM tweaks are refused and HKCU tweaks still work', async () => {
    const runner = createFakeWindows({ admin: false });
    const engine = make(runner, null, false);
    const hklm = await engine.apply('hags');
    assert(!hklm.ok && /administrator/i.test(hklm.message));
    const hkcu = await engine.apply('mouse-accel');
    assert(hkcu.ok);
  });

  await test('a failed write rolls back and leaves no half-applied tweak', async () => {
    const inner = createFakeWindows();
    const flaky = async (cmd, args) => {
      if (cmd === 'reg' && args[0] === 'add' && args[3] === 'MouseThreshold2')
        return { code: 1, stdout: '', stderr: 'ERROR: Access is denied.' };
      return inner(cmd, args);
    };
    flaky.ps = inner.ps;
    flaky.fake = inner.fake;
    const before = inner.fake.dump();
    const engine = make(flaky);
    const r = await engine.apply('mouse-accel');
    assert(!r.ok, 'should report failure');
    assert.strictEqual(inner.fake.dump(), before, 'registry must be unchanged');
    const t = (await engine.listTweaks()).find((x) => x.id === 'mouse-accel');
    assert.strictEqual(t.state, 'none');
    assert(!t.hasBackup);
  });

  await test('ultimate performance falls back to High Performance when the hidden plan is blocked', async () => {
    const inner = createFakeWindows();
    const blocked = async (cmd, args) =>
      cmd === 'powercfg' && args[0] === '-duplicatescheme'
        ? { code: 1, stdout: '', stderr: 'The power scheme does not exist.' }
        : inner(cmd, args);
    blocked.ps = inner.ps;
    blocked.fake = inner.fake;
    const before = inner.fake.dump();
    const engine = make(blocked);
    assert((await engine.apply('ultimate-performance')).ok);
    assert((await engine.revert('ultimate-performance')).ok);
    const after = JSON.parse(inner.fake.dump());
    assert.strictEqual(after.power.active, JSON.parse(before).power.active, 'original plan is active again');
  });

  await test('one-shot cleanup runs, reports a result and refuses to undo', async () => {
    const engine = make(createFakeWindows());
    const r = await engine.apply('clean-temp');
    assert(r.ok && /freed/i.test(r.message));
    const t = (await engine.listTweaks()).find((x) => x.id === 'clean-temp');
    assert.strictEqual(t.state, 'oneshot');
    assert(t.lastRun && /freed/i.test(t.lastRun.message));
    assert(!(await engine.revert('clean-temp')).ok);
  });

  await test('Nagle only targets adapters that have an IP address', async () => {
    const runner = createFakeWindows();
    const engine = make(runner);
    await engine.apply('nagle');
    const dump = JSON.parse(runner.fake.dump()).reg;
    const iface = (g) => dump['hklm\\system\\currentcontrolset\\services\\tcpip\\parameters\\interfaces\\' + g];
    assert(iface('{aaaa-1111}').TcpAckFrequency, 'active adapter tweaked');
    assert(!iface('{bbbb-2222}').TcpAckFrequency, 'disconnected adapter untouched');
  });

  console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
})();
