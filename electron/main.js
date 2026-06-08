const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('node:path');
const db = require('./db');
const { start } = require('./server');

const isDev = !app.isPackaged;
const PORT = 4317;

async function createWindow(apiBase) {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    title: 'BikeParts Storage',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true
    }
  });

  ipcMain.handle('app:getApiBase', () => apiBase);
  ipcMain.handle('app:openPath', (e, p) => shell.openPath(p));

  if (isDev) {
    await win.loadURL('http://localhost:5173');
    win.webContents.openDevTools({ mode: 'detach' });
  } else {
    await win.loadFile(path.join(__dirname, '..', 'renderer', 'dist', 'index.html'));
  }
}

app.whenReady().then(async () => {
  const dataDir = path.join(app.getPath('userData'), 'data');
  db.init(dataDir);
  await start(PORT, '127.0.0.1');
  const apiBase = `http://127.0.0.1:${PORT}`;
  console.log(`[bikeparts] API on ${apiBase}, data dir: ${dataDir}`);

  await createWindow(apiBase);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(apiBase);
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
