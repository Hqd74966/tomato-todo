const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  getAlwaysOnTop: () => ipcRenderer.invoke('get-always-on-top'),
  setAlwaysOnTop: (flag) => ipcRenderer.invoke('set-always-on-top', flag),
  showNotification: (title, body, sound) =>
    ipcRenderer.invoke('show-notification', title, body, sound),
  storeGet: (key) => ipcRenderer.invoke('store-get', key),
  storeSet: (key, data) => ipcRenderer.invoke('store-set', key, data),
  appQuit: () => ipcRenderer.invoke('app-quit'),
  onTrayCommand: (callback) => ipcRenderer.on('tray-command', (_, cmd) => callback(cmd))
});