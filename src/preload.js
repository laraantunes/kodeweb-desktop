const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kodewebDesktop', {
  isDesktop: true,
  platform: process.platform,
  selectWorkspace: () => ipcRenderer.invoke('kodeweb:select-workspace'),
});
