'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const call = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('rezz', {
  init: () => call('init'),
  listTweaks: () => call('tweaks:list'),
  plan: () => call('tweaks:plan'),
  setTweak: (id, on) => call('tweaks:set', id, on),
  applyMany: (ids) => call('tweaks:applyMany', ids),
  undoAll: () => call('tweaks:undoAll'),
  restorePoint: () => call('system:restorePoint'),
  activity: () => call('activity:list'),
  clearActivity: () => call('activity:clear'),
  openDataDir: () => call('system:openDataDir'),
  restart: () => call('system:restart'),
  cancelRestart: () => call('system:cancelRestart'),
  relaunchAdmin: () => call('system:relaunchAdmin'),
  onProgress: (cb) => {
    const fn = (_e, p) => cb(p);
    ipcRenderer.on('progress', fn);
    return () => ipcRenderer.removeListener('progress', fn);
  },
});
