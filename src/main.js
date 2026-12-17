const path = require('path');
const { app, BrowserWindow, ipcMain, Menu, Tray, nativeImage, screen } = require('electron');
const settings = require('./main/settings');
const { buildMenuTemplate } = require('./main/menu');
const { startWindowWatcher } = require('./main/window-watcher');

const IS_DEV = process.argv.includes('--dev');
const ASSETS_DIR = path.join(__dirname, '..', 'assets');

let mainWindow = null;
let tray = null;
let currentDisplayId = null;
let stopWatcher = null;
let lastSegments = [];
let lastPlatformsJson = '';

// Only one ClawPet at a time: a second launch just brings the first one back.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showPet());
  app.whenReady().then(start);
}

app.setAppUserModelId('com.anasbellahcene.clawpet');

function log(message) {
  if (IS_DEV) {
    console.log(`[clawpet] ${message}`);
  }
}

function isAlive() {
  return mainWindow && !mainWindow.isDestroyed();
}

/** Ignores IPC from anything other than our own pet window. */
function isFromPet(event) {
  return isAlive() && event.sender === mainWindow.webContents;
}

function send(channel, payload) {
  if (isAlive()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function sendAction(action) {
  send('pet:action', action);
}

function currentZoom() {
  return settings.zoomFor(settings.get().size);
}

// ------------------------------------------------------------------ displays

function getCurrentDisplay() {
  return screen.getAllDisplays().find((d) => d.id === currentDisplayId) || screen.getPrimaryDisplay();
}

/** Display directly to the left (-1) or right (1) of `display`, sharing some height. */
function neighbour(display, dir) {
  const b = display.bounds;
  return (
    screen.getAllDisplays().find((d) => {
      if (d.id === display.id) return false;
      const o = d.bounds;
      const touches = dir > 0 ? Math.abs(o.x - (b.x + b.width)) <= 2 : Math.abs(o.x + o.width - b.x) <= 2;
      const overlapsVertically = o.y < b.y + b.height && o.y + o.height > b.y;
      return touches && overlapsVertically;
    }) || null
  );
}

function sendDisplays() {
  const display = getCurrentDisplay();
  send('world:displays', {
    hasLeft: Boolean(neighbour(display, -1)),
    hasRight: Boolean(neighbour(display, 1)),
  });
}

/**
 * Moves the transparent overlay onto a display's work area (excluding the
 * taskbar so the pet walks right above it).
 */
function placeOnDisplay(display) {
  currentDisplayId = display.id;
  if (isAlive()) {
    mainWindow.setBounds(display.workArea);
  }
  sendDisplays();
  sendPlatforms(true);
}

function crossDisplay(dir) {
  const target = neighbour(getCurrentDisplay(), dir);
  if (!target) {
    sendDisplays();
    return;
  }
  placeOnDisplay(target);
  settings.update({ displayId: target.id }, { silent: true });
  send('world:arrived', dir);
}

function moveToNextDisplay() {
  const all = screen.getAllDisplays().sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y);
  if (all.length < 2) return;
  const index = all.findIndex((d) => d.id === getCurrentDisplay().id);
  const next = all[(index + 1) % all.length];
  placeOnDisplay(next);
  settings.update({ displayId: next.id }, { silent: true });
  sendAction('reset');
}

function onDisplaysChanged() {
  placeOnDisplay(getCurrentDisplay());
  refreshTrayMenu();
}

// ------------------------------------------------------- window platforms

/**
 * Converts raw physical-pixel window edges into the page's CSS pixels
 * (relative to our window, divided by the zoom factor) and sends them over.
 */
function sendPlatforms(force = false) {
  if (!isAlive()) return;
  const bounds = mainWindow.getBounds();
  const zoom = currentZoom();
  const width = bounds.width / zoom;
  const height = bounds.height / zoom;

  const platforms = [];
  for (const [id, left, right, top, windowLeft] of lastSegments) {
    const a = screen.screenToDipPoint({ x: left, y: top });
    const b = screen.screenToDipPoint({ x: right, y: top });
    const w = screen.screenToDipPoint({ x: windowLeft, y: top });
    const p = {
      id: String(id),
      x1: Math.max(0, (a.x - bounds.x) / zoom),
      x2: Math.min(width, (b.x - bounds.x) / zoom),
      y: (a.y - bounds.y) / zoom,
      wx: (w.x - bounds.x) / zoom,
    };
    if (p.x2 - p.x1 > 20 && p.y > 0 && p.y < height) {
      platforms.push(p);
    }
  }

  const json = JSON.stringify(platforms);
  if (force || json !== lastPlatformsJson) {
    lastPlatformsJson = json;
    send('world:platforms', platforms);
  }
}

function syncWindowWatcher() {
  const enabled = settings.get().climbWindows;
  if (enabled && !stopWatcher) {
    stopWatcher = startWindowWatcher(
      (segments) => {
        lastSegments = segments;
        sendPlatforms();
      },
      { log }
    );
  } else if (!enabled && stopWatcher) {
    stopWatcher();
    stopWatcher = null;
    lastSegments = [];
    sendPlatforms(true);
  }
}

// ---------------------------------------------------------------- window

function applyZoom() {
  if (isAlive()) {
    mainWindow.webContents.setZoomFactor(currentZoom());
    sendPlatforms(true);
  }
}

function showPet() {
  if (!isAlive()) {
    createWindow();
    return;
  }
  mainWindow.showInactive();
  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  refreshTrayMenu();
}

function togglePetVisible() {
  if (isAlive() && mainWindow.isVisible()) {
    mainWindow.hide();
    refreshTrayMenu();
  } else {
    showPet();
  }
}

function menuContext() {
  return {
    sendAction,
    isVisible: Boolean(isAlive() && mainWindow.isVisible()),
    toggleVisible: togglePetVisible,
    displayCount: screen.getAllDisplays().length,
    moveToNextDisplay,
  };
}

/**
 * Creates the frameless, transparent, always-on-top desktop overlay window.
 */
function createWindow() {
  const display = getCurrentDisplay();
  currentDisplayId = display.id;

  mainWindow = new BrowserWindow({
    ...display.workArea,
    show: false,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    backgroundColor: '#00000000',
    icon: path.join(ASSETS_DIR, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  // Keep ClawPet floating above standard Windows applications.
  mainWindow.setAlwaysOnTop(true, 'screen-saver');

  // Click-through on the transparent background by default while forwarding
  // mousemove events so the renderer can detect hovers on the pet.
  mainWindow.setIgnoreMouseEvents(true, { forward: true });

  // The page never needs to navigate or open windows.
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  mainWindow.webContents.on('did-finish-load', () => {
    applyZoom();
    sendDisplays();
  });

  if (IS_DEV) {
    mainWindow.webContents.on('console-message', (event) => {
      console.log(`[renderer:${event.level}] ${event.message}`);
    });
  }

  mainWindow.once('ready-to-show', () => mainWindow.showInactive());
  mainWindow.loadFile(path.join(__dirname, 'index.html'));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(ASSETS_DIR, 'tray.png'));
  tray = new Tray(icon);
  tray.setToolTip('ClawPet');
  tray.on('click', togglePetVisible);
  refreshTrayMenu();
}

function refreshTrayMenu() {
  if (tray && !tray.isDestroyed()) {
    tray.setContextMenu(Menu.buildFromTemplate(buildMenuTemplate(menuContext())));
  }
}

function registerIpc() {
  ipcMain.on('pet:set-ignore-mouse', (event, ignore) => {
    if (!isFromPet(event)) {
      return;
    }
    if (ignore) {
      mainWindow.setIgnoreMouseEvents(true, { forward: true });
    } else {
      mainWindow.setIgnoreMouseEvents(false);
    }
  });

  ipcMain.on('pet:context-menu', (event) => {
    if (!isFromPet(event)) {
      return;
    }
    Menu.buildFromTemplate(buildMenuTemplate(menuContext())).popup({ window: mainWindow });
  });

  ipcMain.on('pet:save-position', (event, ratio) => {
    if (isFromPet(event) && Number.isFinite(ratio)) {
      settings.update({ positionRatio: ratio }, { silent: true });
    }
  });

  ipcMain.on('pet:save-needs', (event, needs) => {
    if (isFromPet(event)) {
      settings.update({ needs }, { silent: true });
    }
  });

  ipcMain.on('pet:cross-display', (event, dir) => {
    if (isFromPet(event) && (dir === -1 || dir === 1)) {
      crossDisplay(dir);
    }
  });

  ipcMain.on('settings:get', (event) => {
    event.returnValue = settings.get();
  });
}

function start() {
  settings.load();
  currentDisplayId = settings.get().displayId;
  registerIpc();
  createWindow();
  createTray();
  syncWindowWatcher();

  settings.onChange((next) => {
    applyZoom();
    syncWindowWatcher();
    refreshTrayMenu();
    send('settings:changed', next);
  });

  // Keep the overlay matched to its display when resolution, scaling,
  // taskbar or the monitor layout changes.
  screen.on('display-metrics-changed', onDisplaysChanged);
  screen.on('display-added', onDisplaysChanged);
  screen.on('display-removed', onDisplaysChanged);
}

app.on('before-quit', () => {
  if (stopWatcher) {
    stopWatcher();
    stopWatcher = null;
  }
  settings.flush();
});

// The tray keeps the app alive; quitting is explicit from the menu.
app.on('window-all-closed', () => {});
