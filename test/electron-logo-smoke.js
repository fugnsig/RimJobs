const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

let mainWindow;
let logoWindow;
let finished = false;
let logoAnchored = false;
const root = path.join(__dirname, '..');
const capturePath = path.join(os.tmpdir(), 'rimjobs-collapsed-logo-smoke.png');
const anchorCapturePath = path.join(os.tmpdir(), 'rimjobs-collapsed-logo-anchor-smoke.png');
const keepCapture = process.env.RIMJOBS_KEEP_SMOKE_CAPTURE === '1';

function finish(error) {
  if (finished) return;
  finished = true;
  if (error) {
    console.error('FAIL electron floating logo smoke:', error.stack || error);
    process.exitCode = 1;
  } else {
    console.log('PASS electron floating logo smoke');
  }
  if (logoWindow && !logoWindow.isDestroyed()) logoWindow.destroy();
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.destroy();
  if (!keepCapture) {
    try { fs.unlinkSync(capturePath); } catch (_) {}
    try { fs.unlinkSync(anchorCapturePath); } catch (_) {}
  }
  app.quit();
}

ipcMain.handle('get-app-version', () => 'test');
ipcMain.handle('get-graphics-status', () => ({ softwareRendering: false, opacitySupported: true }));
ipcMain.handle('record-crash-probe', () => true);
ipcMain.handle('save-app-state', () => ({ ok: true }));
ipcMain.on('load-app-state-sync', event => { event.returnValue = null; });
ipcMain.on('clipboard-read-sync', event => { event.returnValue = ''; });
ipcMain.on('apply-startup-mode', () => {});
ipcMain.on('renderer-ready', () => {});
ipcMain.on('window-set-sizes', () => {});
ipcMain.on('set-native-theme', () => {});
ipcMain.on('window-minimize', () => mainWindow.webContents.send('logo-collapse-request'));
ipcMain.on('window-logo-restore', () => {
  mainWindow.webContents.send('logo-restore-main');
  mainWindow.showInactive();
  logoWindow.webContents.send('collapsed-logo-hide');
});
ipcMain.on('window-logo-toggle-anchor', () => {
  logoAnchored = !logoAnchored;
  logoWindow.webContents.send('collapsed-logo-anchor-changed', logoAnchored);
});

ipcMain.on('window-logo-collapse-ready', async (_event, details) => {
  try {
    if (!details || !Number.isFinite(details.screenX) || !Number.isFinite(details.screenY)) {
      throw new Error('main renderer did not provide the logo handoff point');
    }
    logoWindow.setPosition(Math.round(details.screenX - 44), Math.round(details.screenY - 44), false);
    logoWindow.showInactive();
    logoWindow.webContents.send('collapsed-logo-show');
    mainWindow.hide();
    await new Promise(resolve => setTimeout(resolve, 320));
    const state = await logoWindow.webContents.executeJavaScript(`({
      text: document.body.innerText.trim(),
      imageCount: document.querySelectorAll('body > img').length,
      imageReady: document.getElementById('collapsedLogo').complete,
      settled: !document.body.classList.contains('logo-enter')
    })`);
    logoWindow.webContents.sendInputEvent({ type: 'mouseMove', x: 44, y: 44, movementX: 0, movementY: 0 });
    await new Promise(resolve => setTimeout(resolve, 320));
    const capture = await logoWindow.capturePage();
    if (state.text !== '' || state.imageCount !== 1 || !state.imageReady || !state.settled) {
      throw new Error('collapsed surface is not logo-only: ' + JSON.stringify(state));
    }
    if (capture.isEmpty() || capture.getSize().width !== 88 || capture.getSize().height !== 88) {
      throw new Error('collapsed native capture has the wrong dimensions');
    }
    fs.writeFileSync(capturePath, capture.toPNG());
    logoWindow.webContents.send('collapsed-logo-motion', {
      phase: 'moving', rotation: 0, angularVelocity: 720, frictionPerSecond: 1.35
    });
    await new Promise(resolve => setTimeout(resolve, 100));
    const rolling = await logoWindow.webContents.executeJavaScript(`({
      moving: document.body.classList.contains('logo-moving'),
      rotation: document.getElementById('collapsedLogo').style.getPropertyValue('--logo-roll')
    })`);
    if (!rolling.moving || !Number.parseFloat(rolling.rotation)) {
      throw new Error('collapsed logo did not enter rolling motion: ' + JSON.stringify(rolling));
    }
    logoWindow.webContents.send('collapsed-logo-motion', { phase: 'settling', rotation: 0 });
    await new Promise(resolve => setTimeout(resolve, 360));
    const settled = await logoWindow.webContents.executeJavaScript(`({
      moving: document.body.classList.contains('logo-moving'),
      settling: document.body.classList.contains('logo-settling'),
      rotation: document.getElementById('collapsedLogo').style.getPropertyValue('--logo-roll')
    })`);
    if (settled.moving || settled.settling || settled.rotation !== '0deg') {
      throw new Error('collapsed logo did not settle upright: ' + JSON.stringify(settled));
    }
    await logoWindow.webContents.executeJavaScript(`document.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, button: 2
    }))`);
    await new Promise(resolve => setTimeout(resolve, 30));
    const anchorOn = await logoWindow.webContents.executeJavaScript("document.body.classList.contains('logo-anchored')");
    if (!anchorOn) throw new Error('right click did not enable anchor mode');
    fs.writeFileSync(anchorCapturePath, (await logoWindow.capturePage()).toPNG());
    await logoWindow.webContents.executeJavaScript(`document.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, button: 2
    }))`);
    await new Promise(resolve => setTimeout(resolve, 30));
    const anchorOff = await logoWindow.webContents.executeJavaScript("!document.body.classList.contains('logo-anchored')");
    if (!anchorOff) throw new Error('second right click did not disable anchor mode');
    await logoWindow.webContents.executeJavaScript('window.overlay.restoreFromLogo()');
  } catch (error) {
    finish(error);
  }
});

ipcMain.on('window-logo-restore-ready', async () => {
  try {
    logoWindow.hide();
    await new Promise(resolve => setTimeout(resolve, 480));
    const classes = await mainWindow.webContents.executeJavaScript('document.body.className');
    if (/logo-(?:collapsing|restoring)/.test(classes)) {
      throw new Error('main renderer did not finish its restore animation');
    }
    finish();
  } catch (error) {
    finish(error);
  }
});

app.whenReady().then(async () => {
  const webPreferences = {
    preload: path.join(root, 'preload.js'),
    contextIsolation: true,
    nodeIntegration: false
  };
  mainWindow = new BrowserWindow({
    width: 900,
    height: 700,
    show: false,
    frame: false,
    transparent: true,
    webPreferences
  });
  logoWindow = new BrowserWindow({
    width: 88,
    height: 88,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    focusable: false,
    webPreferences
  });
  await Promise.all([
    mainWindow.loadFile(path.join(root, 'files', 'rimjobs.html')),
    logoWindow.loadFile(path.join(root, 'files', 'collapsed-logo.html'))
  ]);
  mainWindow.showInactive();
  await mainWindow.webContents.executeJavaScript("document.querySelector('.logo-img-wrap').click()");
  setTimeout(() => finish(new Error('floating logo smoke test timed out')), 8000);
}).catch(finish);
