const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { EventEmitter } = require('events');

// Execute the production window lifecycle against an Electron-shaped fake. This
// verifies event ordering and native API calls, not actual Windows composition.
module.exports = function run() {
  let total = 0, failures = 0;
  const check = (label, ok) => {
    total++;
    if (!ok) { failures++; console.log('  FAIL', label); }
  };
  const source = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const rendererSource = fs.readFileSync(path.join(__dirname, '..', 'files', 'app.js'), 'utf8');
  const renderSource = fs.readFileSync(path.join(__dirname, '..', 'files', 'app-render.js'), 'utf8');
  const settingsSource = fs.readFileSync(path.join(__dirname, '..', 'files', 'app-tabs.js'), 'utf8');
  const htmlSource = fs.readFileSync(path.join(__dirname, '..', 'files', 'rimjobs.html'), 'utf8');
  const preloadSource = fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf8');
  const revealSource = source.slice(source.indexOf('let appRevealed = false;'), source.indexOf('\nlet isWidgetMode'));
  const createStart = source.indexOf('function createWindow()');
  const createSource = source.slice(createStart, source.indexOf('\napp.whenReady()', createStart));
  const opacityStart = source.indexOf("ipcMain.on('window-set-opacity'");
  const opacitySource = source.slice(opacityStart, source.indexOf("ipcMain.on('window-toggle-top'", opacityStart));

  function harness(safeMode) {
    const timers = [], reports = [], handlers = {};
    class FakeWindow extends EventEmitter {
      constructor(options) {
        super();
        this.options = options;
        this.visible = false;
        this.destroyed = false;
        this.opacity = 1;
        this.opacityCalls = [];
        this.sent = [];
        this.bounds = { x: 0, y: 0, width: options.width, height: options.height };
        this.webContents = new EventEmitter();
        this.webContents.send = (...args) => this.sent.push(args);
        this.webContents.isDestroyed = () => false;
      }
      isDestroyed() { return this.destroyed; }
      isVisible() { return this.visible; }
      isMinimized() { return false; }
      getOpacity() { return this.opacity; }
      setOpacity(value) { this.opacityCalls.push(value); this.opacity = value; }
      getBounds() { return this.bounds; }
      setBounds(bounds) { this.bounds = bounds; }
      showInactive() { this.visible = true; this.emit('show'); }
      setFocusable() {}
      setAlwaysOnTop() {}
      setVisibleOnAllWorkspaces() {}
      setMinimumSize() {}
      setIcon() {}
      loadFile() {}
    }
    const ctx = vm.createContext({
      GPU_SAFE_MODE_ACTIVE: safeMode,
      win: null,
      BrowserWindow: FakeWindow,
      WIDGET_SIZE: { width: 420, height: 700 },
      FULL_SIZE: { width: 1200, height: 850 },
      alwaysOnTop: true,
      collapsedLockHeight: null,
      forceTaskbar() {},
      appendCrashReport: (event, details) => reports.push({ event, details }),
      setTimeout: (fn, delay) => timers.push({ fn, delay }),
      screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }) },
      ipcMain: { on: (name, fn) => { handlers[name] = fn; } },
      path, __dirname: path.join(__dirname, '..'), console: { log() {}, warn() {}, error() {} }
    });
    vm.runInContext(revealSource + '\n' + createSource + '\n' + opacitySource, ctx);
    ctx.createWindow();
    const flush = () => {
      let count = 0;
      while (timers.length && count++ < 100) {
        timers.sort((a, b) => a.delay - b.delay);
        timers.shift().fn();
      }
      if (timers.length) throw new Error('Window timers did not settle');
    };
    return { ctx, window: ctx.win, reports, handlers, flush };
  }

  const safe = harness(true);
  safe.window.webContents.emit('did-finish-load');
  safe.ctx.revealWindow();
  safe.flush();
  check('software window uses an opaque surface', safe.window.options.transparent === false
    && safe.window.options.backgroundColor === '#14181d');
  check('software window becomes visible', safe.window.isVisible());
  check('software startup never calls native opacity', safe.window.opacityCalls.length === 0);
  safe.handlers['window-set-opacity']({}, 0.3);
  safe.handlers['window-set-opacity']({}, 1);
  check('software mode blocks all native opacity commands', safe.window.opacityCalls.length === 0);
  safe.window.webContents.emit('did-finish-load');
  safe.ctx.revealWindow();
  safe.flush();
  check('software reload stays visible without opacity calls', safe.window.isVisible() && safe.window.opacityCalls.length === 0);
  check('reveal probe includes presentation state', safe.reports.some(r => r.event === 'window.revealed'
    && r.details.visible && r.details.opacity === 1 && r.details.softwareRendering));

  const normal = harness(false);
  normal.window.webContents.emit('did-finish-load');
  normal.ctx.revealWindow();
  normal.flush();
  check('normal mode retains transparent overlay', normal.window.options.transparent === true);
  check('normal fade finishes at full opacity', normal.window.getOpacity() === 1);
  normal.handlers['window-set-opacity']({}, 0.55);
  normal.window.webContents.emit('did-finish-load');
  normal.ctx.revealWindow();
  normal.flush();
  check('reload does not hide an already revealed window', normal.window.isVisible() && normal.window.getOpacity() === 0.55);
  normal.handlers['window-set-opacity']({}, NaN);
  check('invalid opacity is ignored', normal.window.getOpacity() === 0.55);
  normal.handlers['window-set-opacity-lock']({}, true);
  normal.handlers['window-set-opacity']({}, 0.8);
  check('native transparency lock rejects later opacity changes', normal.window.getOpacity() === 0.55);
  normal.handlers['window-set-opacity-lock']({}, false);
  normal.handlers['window-set-opacity']({}, 0.8);
  check('unlock restores opacity changes', normal.window.getOpacity() === 0.8);
  normal.window.emit('will-resize', { preventDefault() {} }, { x: 0, y: 0, width: 731, height: 509 });
  check('interactive native resize reports exact dimensions to the renderer',
    normal.window.sent.some(([channel, dimensions]) => channel === 'window-resize-dimensions'
      && dimensions.width === 731 && dimensions.height === 509 && dimensions.phase === 'resizing'));
  normal.window.bounds = { x: 0, y: 0, width: 731, height: 509 };
  normal.window.emit('resized');
  check('native resize completion is reported only after the gesture ends',
    normal.window.sent.some(([channel, dimensions]) => channel === 'window-resize-dimensions'
      && dimensions.width === 731 && dimensions.height === 509 && dimensions.phase === 'end'));

  const lockedStartup = harness(false);
  lockedStartup.handlers['window-set-opacity']({}, 0.62);
  lockedStartup.handlers['window-set-opacity-lock']({}, true);
  lockedStartup.handlers['window-set-opacity']({}, 0.9);
  lockedStartup.ctx.revealWindow();
  lockedStartup.flush();
  check('saved locked opacity becomes the startup fade target', lockedStartup.window.getOpacity() === 0.62);

  const earlyReady = harness(false);
  earlyReady.ctx.revealWindow();
  earlyReady.flush();
  earlyReady.window.webContents.emit('did-finish-load');
  earlyReady.flush();
  check('late did-finish-load cannot undo renderer-ready', earlyReady.window.getOpacity() === 1);

  const stalled = harness(true);
  stalled.flush();
  check('watchdog works without any renderer load events', stalled.window.isVisible()
    && stalled.reports.some(r => r.details.reason === 'startup-timeout'));

  const closed = harness(true);
  closed.window.destroyed = true;
  closed.ctx.win = null;
  closed.flush();
  check('watchdog ignores destroyed windows', !closed.window.visible);

  check('renderer persists and applies the transparency lock',
    rendererSource.includes('transparencyLocked: false')
    && rendererSource.includes('setTransparencyLocked(locked)')
    && rendererSource.includes('setWindowOpacity(value)'));
  check('settings and title bar expose the transparency lock safely',
    settingsSource.includes('Lock window transparency')
    && htmlSource.includes('App.setWindowOpacity(this.value/100)')
    && preloadSource.includes("setOpacityLock: (locked) => ipcRenderer.send('window-set-opacity-lock', locked)"));
  check('manual window resizing exposes an opt-in live dimensions tag',
    source.includes("win.webContents.send('window-resize-dimensions'")
      && preloadSource.includes('onWindowResizeDimensions: (callback)')
      && rendererSource.includes('_initWindowResizeDimensions()')
      && rendererSource.includes('showWindowResizeDimensions: false')
      && settingsSource.includes('Show dimensions while resizing'));
  check('startup does not render a large active view or hidden priority table twice',
    rendererSource.includes("this.renderAll({ skipActiveView: true, skipTable: this.state.activeTab !== 'work' })")
      && renderSource.includes('if (!opts || !opts.skipTable)')
      && renderSource.includes('if (!opts || !opts.skipActiveView)'));

  return { name: 'window visibility and graphics recovery', total, failures };
};
