'use strict';
// The app's backend API, shared by Electron (via IPC) and the browser test harness.
// Each handler is (emit, ...args) => result. `emit` pushes progress events to the UI.

function createApi({ engine, runner, hw, demo, isAdmin, version, platform, openDataDir, relaunchAdmin }) {
  return {
    init: async () => ({
      demo,
      platform,
      isAdmin,
      hw,
      version,
      categories: engine.categories,
      dataDir: engine.stateDir,
    }),
    'tweaks:list': async () => engine.listTweaks(),
    'tweaks:plan': async () => engine.plan(),
    'tweaks:set': async (_emit, id, on) => (on ? engine.apply(id) : engine.revert(id)),
    'tweaks:applyMany': async (emit, ids) => engine.applyMany(ids, emit),
    'tweaks:undoAll': async (emit) => engine.revertAll(emit),
    'system:restorePoint': async () => engine.createRestorePoint(),
    'activity:list': async () => engine.getActivity(),
    'activity:clear': async () => engine.clearActivity(),
    'system:openDataDir': async () => openDataDir(),
    'system:restart': async () => {
      if (demo) return { demo: true };
      await runner('shutdown', ['/r', '/t', '15', '/c', 'Rezz Tweaks: restarting to finish applying tweaks']);
      return {};
    },
    'system:cancelRestart': async () => {
      if (!demo) await runner('shutdown', ['/a']);
      return {};
    },
    'system:relaunchAdmin': async () => {
      if (demo) throw new Error('Demo mode does not need administrator rights.');
      return relaunchAdmin();
    },
  };
}

module.exports = { createApi };
