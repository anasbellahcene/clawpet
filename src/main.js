const path = require('path');
const { app, BrowserWindow, ipcMain, Menu, Tray, nativeImage, screen } = require('electron');
const settings = require('./main/settings');
const { buildMenuTemplate } = require('./main/menu');

const IS_DEV = process.argv.includes('--dev');
const ASSETS_DIR = path.join(__dirname, '..', 'assets');

let mainWindow = null;
let tray = null;

// Only one ClawPet at a time: a second launch just brings the first one back.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showPet());
  app.whenReady().then(start);
}

app.setAppUserModelId('com.anasbellahcene.clawpet');

/** Ignores IPC from anything other than our own pet window. */
function isFromPet(event) {
  return mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents;
}

function sendAction(action) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('pet:action', action);
  }
}

/**
 * Syncs the transparent overlay window to the primary display's work area
 * (excluding the Windows taskbar so the pet walks right above it).
 */
function syncWindowToWorkArea() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  mainWindow.setBounds(screen.getPrimaryDisplay().workArea);
}

function applyZoom() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.setZoomFactor(settings.zoomFor(settings.get().size));
  }
}

function showPet() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  mainWindow.showInactive();
  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  refreshTrayMenu();
}

function togglePetVisible() {
  if (mainWindow && mainWindow.isVisible()) {
    mainWindow.hide();
    refreshTrayMenu();
  } else {
    showPet();
  }
}

function menuContext() {
  return {
    sendAction,
    isVisible: Boolean(mainWindow && mainWindow.isVisible()),
    toggleVisible: togglePetVisible,
  };
}

/**
 * Creates the frameless, transparent, always-on-top desktop overlay window.
 */
function createWindow() {
  const { x, y, width, height } = screen.getPrimaryDisplay().workArea;

  mainWindow = new BrowserWindow({
    x,
    y,
    width,
    height,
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

  mainWindow.webContents.on('did-finish-load', applyZoom);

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

  ipcMain.on('settings:get', (event) => {
    event.returnValue = settings.get();
  });
}

function start() {
  settings.load();
  registerIpc();
  createWindow();
  createTray();

  settings.onChange((next) => {
    applyZoom();
    refreshTrayMenu();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('settings:changed', next);
    }
  });

  // Keep overlay bounds synchronized if display resolution or taskbar changes.
  screen.on('display-metrics-changed', syncWindowToWorkArea);
  screen.on('display-removed', syncWindowToWorkArea);
}

app.on('before-quit', () => settings.flush());

// The tray keeps the app alive; quitting is explicit from the menu.
app.on('window-all-closed', () => {});
