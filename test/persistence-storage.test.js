/**
 * Persistence routing: large state bypasses Chromium localStorage, small state
 * rotates the previous primary into backup, and unchanged state is not rewritten.
 */
const { loadScripts } = require('./_harness');

module.exports = async function run() {
  let failures = 0, total = 0;
  const fail = (message) => { failures++; console.log('  FAIL', message); };
  const check = (label, condition) => { total++; if (!condition) fail(`[${label}]`); };
  const eq = (label, got, expected) => check(
    `${label}: got ${JSON.stringify(got)}, expected ${JSON.stringify(expected)}`,
    got === expected
  );

  const values = new Map();
  const writes = [];
  const localStorage = {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, value); writes.push([key, value]); },
  };
  const window = { overlay: {} };
  const ctx = loadScripts(['app-save.js'], {
    App: {}, window, localStorage,
    document: { getElementById: () => null, body: { prepend() {} } },
  });

  const makeApp = () => Object.assign(Object.create(ctx.App), {
    state: { settings: { savePath: '' }, colonyName: 'Test' },
    _crashProbe() {},
    _hideSaveWarning() {},
    _showSaveWarning() {},
    _updateSavePill() {},
    showConfirm: () => Promise.reject(new Error('not selected')),
  });

  let internalPayload = null;
  window.overlay = {
    saveAppState(json) { internalPayload = json; return Promise.resolve({ ok: true }); },
  };
  const large = 'x'.repeat(1024 * 1024);
  const largeResult = await makeApp().saveData(large);
  eq('large state uses internal writer', internalPayload, large);
  eq('large state reports success', largeResult.ok, true);
  eq('large state performs no localStorage writes', writes.length, 0);

  window.overlay = {};
  values.set('rimjobs', 'old-primary');
  values.set('rimjobs_backup', 'older-backup');
  writes.length = 0;
  makeApp().saveData('new-primary');
  eq('small state saves new primary', values.get('rimjobs'), 'new-primary');
  eq('small state backs up previous primary', values.get('rimjobs_backup'), 'old-primary');
  eq('changed small state performs two writes', writes.length, 2);

  writes.length = 0;
  makeApp().saveData('new-primary');
  eq('unchanged small state performs no writes', writes.length, 0);

  let applied = null;
  const stored = JSON.stringify({ pawns: [], priorities: {}, settings: {} });
  window.overlay = {
    loadAppState(source) {
      return source === 'primary' ? { ok: true, data: stored } : { ok: false };
    },
    saveAppState() { return Promise.resolve({ ok: true }); },
  };
  const receiver = makeApp();
  receiver._applyLoadedData = data => { applied = data; };
  receiver.loadData();
  check('internal state is applied before localStorage fallback', applied && Array.isArray(applied.pawns));
  eq('internal state remains canonical for later saves', receiver._usesInternalState, true);

  return { name: 'persistence storage routing', failures, total };
};
