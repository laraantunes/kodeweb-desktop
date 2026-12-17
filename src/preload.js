const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kodewebDesktop', {
  isDesktop: true,
  platform: process.platform,
  selectWorkspace: () => ipcRenderer.invoke('kodeweb:select-workspace'),
  checkForUpdates: () => ipcRenderer.invoke('kodeweb:check-updates'),
  takeLaunch: () => ipcRenderer.invoke('kodeweb:take-launch'),
  onLaunch: (callback) => ipcRenderer.on('kodeweb:launch', () => callback()),
  readFile: (path) => ipcRenderer.invoke('kodeweb:read-file', path),
  writeFile: (path, content) => ipcRenderer.invoke('kodeweb:write-file', path, content),
});
