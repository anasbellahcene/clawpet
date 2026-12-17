const path = require('path');
const { app, BrowserWindow, ipcMain, Menu, screen } = require('electron');

let mainWindow = null;

/**
 * Syncs the transparent overlay window to the primary display's work area
 * (excluding the Windows taskbar so the pet walks right above it).
 */
function syncWindowToWorkArea() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }

  const { x, y, width, height } = screen.getPrimaryDisplay().workArea;
  mainWindow.setBounds({ x, y, width, height });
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
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
    },
  });

  // Keep ClawPet floating above standard Windows applications.
  mainWindow.setAlwaysOnTop(true, 'screen-saver');

  // Enable click-through on the transparent background by default while
  // forwarding mousemove events so the renderer can detect hovers on the pet.
  mainWindow.setIgnoreMouseEvents(true, { forward: true });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Keep overlay bounds synchronized if display resolution or taskbar changes.
  screen.on('display-metrics-changed', syncWindowToWorkArea);
}

/**
 * Toggles OS-level click-through when the pointer enters or leaves the pet.
 */
ipcMain.on('set-ignore-mouse-events', (event, ignore, options) => {
  const targetWindow = BrowserWindow.fromWebContents(event.sender);
  if (!targetWindow || targetWindow.isDestroyed()) {
    return;
  }

  targetWindow.setIgnoreMouseEvents(Boolean(ignore), options || undefined);
});

/**
 * Displays a minimal native context menu when right-clicking the pet.
 */
ipcMain.on('show-context-menu', (event, payload = {}) => {
  const targetWindow = BrowserWindow.fromWebContents(event.sender);
  if (!targetWindow || targetWindow.isDestroyed()) {
    return;
  }

  const isWalkingPaused = Boolean(payload.isWalkingPaused);

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Jump',
      click: () => event.sender.send('pet-action', 'jump'),
    },
    {
      label: 'Parachute Drop',
      click: () => event.sender.send('pet-action', 'parachute'),
    },
    {
      label: 'Rocket Dash',
      click: () => event.sender.send('pet-action', 'dash'),
    },
    {
      label: 'Animations',
      submenu: [
        {
          label: 'Dance',
          click: () => event.sender.send('pet-action', 'dance'),
        },
        {
          label: 'Cool Sunglasses',
          click: () => event.sender.send('pet-action', 'sunglasses'),
        },
        {
          label: 'Backflip',
          click: () => event.sender.send('pet-action', 'backflip'),
        },
        {
          label: 'Take a Nap',
          click: () => event.sender.send('pet-action', 'sleep'),
        },
        {
          label: 'Give Love',
          click: () => event.sender.send('pet-action', 'love'),
        },
      ],
    },
    { type: 'separator' },
    {
      label: isWalkingPaused ? 'Resume Walking' : 'Pause Walking',
      click: () => event.sender.send('pet-action', 'toggle-walk'),
    },
    {
      label: 'Reset Position',
      click: () => event.sender.send('pet-action', 'reset'),
    },
    { type: 'separator' },
    {
      label: 'Quit ClawPet',
      click: () => app.quit(),
    },
  ]);

  contextMenu.popup({ window: targetWindow });
});

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  app.quit();
});
