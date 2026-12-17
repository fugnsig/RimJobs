const { contextBridge, ipcRenderer } = require('electron');

// Minimal preload for the floating collapsed-logo window: exposes only the
// explicit logo interaction IPC operations and zero file, clipboard, or scan access.
contextBridge.exposeInMainWorld('overlay', {
  restoreFromLogo: () => ipcRenderer.send('window-logo-restore'),
  logoRestoreReady: () => ipcRenderer.send('window-logo-restore-ready'),
  logoDragStart: (x, y) => ipcRenderer.send('window-logo-drag-start', x, y),
  logoDragMove: (x, y) => ipcRenderer.send('window-logo-drag-move', x, y),
  logoDragEnd: () => ipcRenderer.send('window-logo-drag-end'),
  toggleLogoAnchor: () => ipcRenderer.send('window-logo-toggle-anchor'),
  onCollapsedLogoShow: (callback) => {
    ipcRenderer.removeAllListeners('collapsed-logo-show');
    ipcRenderer.on('collapsed-logo-show', () => callback());
  },
  onCollapsedLogoHide: (callback) => {
    ipcRenderer.removeAllListeners('collapsed-logo-hide');
    ipcRenderer.on('collapsed-logo-hide', () => callback());
  },
  onCollapsedLogoMotion: (callback) => {
    ipcRenderer.removeAllListeners('collapsed-logo-motion');
    ipcRenderer.on('collapsed-logo-motion', (_, motion) => callback(motion));
  },
  onCollapsedLogoAnchorChanged: (callback) => {
    ipcRenderer.removeAllListeners('collapsed-logo-anchor-changed');
    ipcRenderer.on('collapsed-logo-anchor-changed', (_, anchored) => callback(anchored));
  }
});
