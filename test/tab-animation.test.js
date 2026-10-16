const { loadScripts } = require('./_harness');

module.exports = function run() {
  let failures = 0;
  let total = 0;
  const check = (label, condition) => {
    total++;
    if (!condition) {
      failures++;
      console.log('  FAIL', label);
    }
  };

  const makeClassList = (initial = []) => ({
    values: new Set(initial),
    add(name) { this.values.add(name); },
    remove(name) { this.values.delete(name); },
    toggle(name, force) {
      if (force === undefined) force = !this.values.has(name);
      if (force) this.values.add(name);
      else this.values.delete(name);
      return force;
    },
    contains(name) { return this.values.has(name); },
  });

  const viewIds = ['work', 'settings', 'dash', 'sched', 'help', 'blue', 'notes',
    'armoury', 'ideo', 'relations', 'records', 'raid', 'legal'];
  const elements = {};
  viewIds.forEach(id => {
    elements['view-' + id] = { style: {}, classList: makeClassList(['view-anim']) };
    elements['tab-' + id] = { id: 'tab-' + id, style: {}, classList: makeClassList() };
  });
  const main = { classList: makeClassList() };
  const frameQueue = [];
  const requestAnimationFrame = callback => {
    frameQueue.push(callback);
    return frameQueue.length;
  };
  const flushFrame = () => {
    const callbacks = frameQueue.splice(0);
    callbacks.forEach(callback => callback());
  };

  const document = {
    body: { classList: makeClassList() },
    documentElement: { style: { setProperty() {} }, setAttribute() {} },
    addEventListener() {},
    getElementById(id) { return elements[id] || null; },
    querySelector(selector) { return selector === '.main' ? main : null; },
    querySelectorAll(selector) {
      return selector === '.main-tab'
        ? viewIds.map(id => elements['tab-' + id])
        : [];
    },
  };
  const window = { addEventListener() {}, overlay: null };

  const ctx = loadScripts(['data.js', 'app.js'], {
    document,
    window,
    requestAnimationFrame,
    cancelAnimationFrame() {},
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  });
  const App = ctx.App;
  App._renderTabView = () => {};
  App._maybePrefetchForTab = () => {};
  App.applyTabVisibility = () => {};
  App.triggerAutoSave = () => {};

  App.setTab('armoury');
  check('TAB-ANIM-001 active animation class is removed synchronously',
    !elements['view-armoury'].classList.contains('view-anim'));
  flushFrame();
  check('TAB-ANIM-002 animation waits for the second frame',
    !elements['view-armoury'].classList.contains('view-anim'));
  flushFrame();
  check('TAB-ANIM-003 active animation class is restored on the second frame',
    elements['view-armoury'].classList.contains('view-anim'));

  App.setTab('armoury');
  flushFrame();
  App.setTab('settings');
  flushFrame();
  check('TAB-ANIM-004 stale Armoury callback cannot restore the class after leaving',
    !elements['view-armoury'].classList.contains('view-anim'));
  check('TAB-ANIM-005 new tab still waits for its second frame',
    !elements['view-settings'].classList.contains('view-anim'));
  flushFrame();
  check('TAB-ANIM-006 current tab animation completes after stale callback suppression',
    elements['view-settings'].classList.contains('view-anim'));

  App.setTab('armoury');
  App.setTab('settings');
  App.setTab('armoury');
  flushFrame();
  flushFrame();
  check('TAB-ANIM-007 rapid Armoury round trip animates the final active tab',
    elements['view-armoury'].classList.contains('view-anim'));
  check('TAB-ANIM-008 rapid Armoury round trip leaves the inactive tab unanimated',
    !elements['view-settings'].classList.contains('view-anim'));

  return { name: 'tab animation restart', total, failures };
};
