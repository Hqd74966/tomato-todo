const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, screen, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');

let win = null;
let tray = null;
let forceQuit = false;

// ── Data Store ──────────────────────────────────────────────────────────────

function getDataDir() {
  const dir = path.join(app.getPath('userData'), 'data');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getStorePath(key) {
  return path.join(getDataDir(), `${key}.json`);
}

function getDefaultData(key) {
  switch (key) {
    case 'settings':
      return {
        focusDuration: 25,
        shortBreakDuration: 5,
        longBreakDuration: 15,
        longBreakInterval: 4,
        soundEnabled: true,
        notificationEnabled: true,
        alwaysOnTop: true,
        autoStartBreaks: false,
        autoStartPomodoros: false
      };
    case 'tasks':
      return { tasks: [], activeTaskId: null };
    case 'statistics':
      return { sessions: [], dailyGoal: 8 };
    default:
      return {};
  }
}

function loadStore(key) {
  try {
    return JSON.parse(fs.readFileSync(getStorePath(key), 'utf-8'));
  } catch {
    const def = getDefaultData(key);
    saveStore(key, def);
    return def;
  }
}

function saveStore(key, data) {
  fs.writeFileSync(getStorePath(key), JSON.stringify(data, null, 2), 'utf-8');
}

// ── Window ──────────────────────────────────────────────────────────────────

function createWindow() {
  const settings = loadStore('settings');
  const { width: screenW, height: screenH } = screen.getPrimaryDisplay().workAreaSize;

  win = new BrowserWindow({
    width: 420,
    height: 640,
    minWidth: 380,
    minHeight: 560,
    x: Math.round((screenW - 420) / 2),
    y: Math.round((screenH - 640) / 2),
    alwaysOnTop: settings.alwaysOnTop,
    title: '番茄钟',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.loadFile(path.join(__dirname, 'src', 'index.html'));

  win.on('close', (e) => {
    if (!forceQuit) {
      e.preventDefault();
      win.hide();
    }
  });
}

// ── Tray ────────────────────────────────────────────────────────────────────

function createTray() {
  const iconPath = path.join(__dirname, 'assets', 'icon.png');
  let trayIcon;
  try {
    trayIcon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  } catch {
    trayIcon = nativeImage.createEmpty();
  }
  tray = new Tray(trayIcon);
  tray.setToolTip('番茄钟');

  const menu = Menu.buildFromTemplate([
    { label: '显示窗口', click: () => { win.show(); win.focus(); } },
    { label: '开始专注', click: () => win.webContents.send('tray-command', 'start-focus') },
    { label: '暂停 / 继续', click: () => win.webContents.send('tray-command', 'toggle-pause') },
    { type: 'separator' },
    { label: '退出', click: () => { forceQuit = true; app.quit(); } }
  ]);
  tray.setContextMenu(menu);
  tray.on('double-click', () => { win.show(); win.focus(); });
}

// ── IPC Handlers ────────────────────────────────────────────────────────────

function setupIPC() {
  ipcMain.handle('get-always-on-top', () => {
    return win ? win.isAlwaysOnTop() : false;
  });

  ipcMain.handle('set-always-on-top', (_, flag) => {
    if (win) win.setAlwaysOnTop(flag);
    const settings = loadStore('settings');
    settings.alwaysOnTop = flag;
    saveStore('settings', settings);
  });

  ipcMain.handle('show-notification', (_, title, body, soundEnabled) => {
    if (Notification.isSupported()) {
      new Notification({ title, body, silent: !soundEnabled }).show();
    }
  });

  ipcMain.handle('store-get', (_, key) => {
    return loadStore(key);
  });

  ipcMain.handle('store-set', (_, key, data) => {
    saveStore(key, data);
  });

  ipcMain.handle('app-quit', () => {
    forceQuit = true;
    app.quit();
  });
}

// ── App Lifecycle ───────────────────────────────────────────────────────────

app.whenReady().then(() => {
  setupIPC();
  createWindow();
  createTray();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
  else win.show();
});

app.on('before-quit', () => {
  forceQuit = true;
});