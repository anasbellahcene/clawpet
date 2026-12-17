// Sandboxed preload: exposes a tiny, explicit API to the renderer instead of
// giving it Node.js or raw ipcRenderer access.
const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('clawpet', {
  /** true = clicks pass through the window to the desktop. */
  setIgnoreMouseEvents: (ignore) => ipcRenderer.send('pet:set-ignore-mouse', Boolean(ignore)),
  showContextMenu: () => ipcRenderer.send('pet:context-menu'),
  savePosition: (ratio) => ipcRenderer.send('pet:save-position', Number(ratio)),
  /** Synchronous so the first frame already uses the saved settings. */
  getSettings: () => ipcRenderer.sendSync('settings:get'),
  onSettingsChanged: (callback) => subscribe('settings:changed', callback),
  onAction: (callback) => subscribe('pet:action', callback),
});
