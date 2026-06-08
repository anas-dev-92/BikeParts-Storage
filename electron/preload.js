const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bikeparts', {
  getApiBase: () => ipcRenderer.invoke('app:getApiBase'),
  openPath: (p) => ipcRenderer.invoke('app:openPath', p)
});
