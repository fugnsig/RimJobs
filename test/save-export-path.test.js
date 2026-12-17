/** Edited-save exports must leave the imported file untouched, including aliases. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { loadScripts } = require('./_harness');

module.exports = async function run() {
  let total = 0, failures = 0;
  const check = (label, condition) => {
    total++;
    if (!condition) { failures++; console.log('  FAIL', label); }
  };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rimjobs-export-test-'));
  const sourceDir = path.join(root, 'saves');
  fs.mkdirSync(sourceDir);
  const source = path.join(sourceDir, 'colony.rws');
  const output = path.join(root, 'edited.rws');
  const hardLink = path.join(root, 'linked.rws');
  const junction = path.join(root, 'alias');
  const original = '<savegame>original modded XML</savegame>';
  const edited = '<savegame>edited XML</savegame>';
  fs.writeFileSync(source, original);
  let handler, selected = { filePath: output }, dialogCalls = 0;
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const start = main.indexOf("ipcMain.handle('export-edited-save'");
  const end = main.indexOf('// Default to RimWorld\'s Blueprints folder', start);
  try {
    vm.runInNewContext(main.slice(start, end), {
      require, path, win: {}, savesDir: () => root,
      ipcMain: { handle(_name, callback) { handler = callback; } },
      dialog: { async showSaveDialog() { dialogCalls++; return selected; } },
    });
    const exportTo = async (target, input = source) => {
      selected = { filePath: target };
      return handler(null, 'colony_rimjobs', edited, input);
    };
    for (const target of [source, source.toUpperCase(), path.join(sourceDir, '..', 'saves', 'colony.rws')]) {
      const result = await exportTo(target);
      check('original path and spelling variants are rejected', result.ok === false);
      check('rejected export leaves original bytes intact', fs.readFileSync(source, 'utf8') === original);
    }
    let linked = false;
    try { fs.linkSync(source, hardLink); linked = true; }
    catch (err) { if (!['EPERM', 'EXDEV', 'ENOTSUP'].includes(err && err.code)) throw err; }
    if (linked) check('hard link to original is rejected', (await exportTo(hardLink)).ok === false);
    let symlinked = false;
    try { fs.symlinkSync(sourceDir, junction, 'junction'); symlinked = true; }
    catch (err) { if (!['EPERM', 'EXDEV', 'ENOTSUP'].includes(err && err.code)) throw err; }
    if (symlinked) check('directory alias to original is rejected', (await exportTo(path.join(junction, 'colony.rws'))).ok === false);
    check('alias exports leave original intact', fs.readFileSync(source, 'utf8') === original);
    check('different file exports successfully', (await exportTo(output)).ok === true);
    check('new file contains edited XML', fs.readFileSync(output, 'utf8') === edited);
    fs.writeFileSync(output, 'previous export');
    check('existing independent export can be replaced', (await exportTo(output)).ok === true);
    check('replacement contains edited XML', fs.readFileSync(output, 'utf8') === edited);
    check('successful exports preserve original', fs.readFileSync(source, 'utf8') === original);
    selected = { canceled: true };
    check('cancel returns without exporting', await handler(null, 'edited', edited, source) === null);
    const callsBefore = dialogCalls;
    check('missing source path is rejected', (await handler(null, 'edited', edited)).ok === false);
    check('missing source does not open a save dialog', dialogCalls === callsBefore);
    check('unavailable source is rejected', (await exportTo(output, path.join(root, 'missing.rws'))).ok === false);

    // Exercise the renderer and preload together, including a concurrent import.
    let bridge, forwarded;
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf8'), {
      require: () => ({
        contextBridge: { exposeInMainWorld(_name, value) { bridge = value; } },
        ipcRenderer: { invoke: async (...args) => { forwarded = args; return null; }, on() {}, send() {} },
      }),
    });
    const window = { overlay: bridge };
    const ctx = loadScripts(['app-save.js'], { App: {}, window });
    const app = Object.assign(Object.create(ctx.App), {
      _lastSaveFilePath: source, toast() {},
      _readSaveText: async () => original,
      buildEditedSaveText: () => ({ text: edited }),
    });
    bridge.readSaveFile = async input => {
      check('renderer reads captured original path', input === source);
      app._lastSaveFilePath = path.join(root, 'another-import.rws');
      return {};
    };
    await app.exportEditedSave();
    check('renderer exports through correct IPC channel', forwarded[0] === 'export-edited-save');
    check('suggested filename follows original import', forwarded[1] === 'colony_rimjobs');
    check('edited XML crosses preload bridge', forwarded[2] === edited);
    check('original path survives concurrent import and preload bridge', forwarded[3] === source);
  } finally {
    // Remove only the named fixtures created in this test's unique directory.
    if (fs.existsSync(junction)) fs.unlinkSync(junction);
    for (const file of [output, hardLink, source]) if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(sourceDir);
    fs.rmdirSync(root);
  }
  return { name: 'edited save original-path protection', total, failures };
};
