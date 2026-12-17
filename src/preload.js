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
  saveNeeds: (needs) => ipcRenderer.send('pet:save-needs', needs),
  /** Ask to move the pet window to the display on the left (-1) or right (1). */
  crossDisplay: (dir) => ipcRenderer.send('pet:cross-display', dir < 0 ? -1 : 1),
  /** Synchronous so the first frame already uses the saved settings. */
  getSettings: () => ipcRenderer.sendSync('settings:get'),
  onSettingsChanged: (callback) => subscribe('settings:changed', callback),
  onAction: (callback) => subscribe('pet:action', callback),
  /** Top edges of other windows the pet can stand on, in page coordinates. */
  onPlatforms: (callback) => subscribe('world:platforms', callback),
  /** Which sides have a neighbouring display: { hasLeft, hasRight }. */
  onDisplays: (callback) => subscribe('world:displays', callback),
  onDisplayArrived: (callback) => subscribe('world:arrived', callback),
});
