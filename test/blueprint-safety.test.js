/**
 * Regression coverage for Blueprint mutation history, cancellation, collision,
 * bounded imports, cost grouping, and untrusted label rendering.
 */
const { loadScripts } = require('./_harness');

module.exports = function run() {
  let failures = 0, total = 0;
  const check = (condition, message) => {
    total++;
    if (!condition) { failures++; console.log('  FAIL', message); }
  };

  const ctx = loadScripts(['data.js', 'app-blueprint.js'], {
    App: { state: {} },
    document: { getElementById: () => null, querySelectorAll: () => [], body: { classList: { contains: () => false } } },
    window: {},
    _modBadge: () => '',
  });
  const App = ctx.App;
  App.GRID_W = 60;
  App.GRID_H = 60;
  App.allBuildings = ctx.PRESET_BUILDINGS;
  App.allMaterials = [];
  App._calculateAdaptiveGrid = () => {};
  App.renderBlueprint = () => {};
  App.renderBlueprintSidebar = () => {};
  App._canvasFullDraw = () => {};
  App._updateBill = () => {};
  App.triggerAutoSave = () => {};
  App._refreshCaches = () => {};
  App._snapToGrid = value => value;
  App.toast = message => { App._lastToast = message; };

  const reset = blueprints => {
    App.state = {
      blueprints: JSON.parse(JSON.stringify(blueprints || {})), roomLabels: {},
      blueprintHistory: [], customMaterials: [], customBuildings: {},
      deletedMaterials: [], deletedPresetBuildings: [], deletedPresetBiomes: [],
      customBiomes: [], prefabs: {}, stamps: {}, buildingOverrides: {},
      settings: {}, drawMode: 'box', activeTool: 'gen_wall', activeLayer: 'struct',
      blueprintRot: 0, bpForceReplace: false, biome: 'none',
    };
    App.blueprintHistoryIdx = 0;
    App.state.blueprintHistory = [App._blueprintSnapshot()];
  };

  // Two edits must undo to the immediately preceding state, then redo exactly.
  reset({});
  App.recordBlueprintHistory();
  App.state.blueprints['1,1'] = { floor: null, struct: 'gen_wall' };
  App.recordBlueprintHistory();
  App.state.blueprints['2,2'] = { floor: null, struct: 'door' };
  App.undo();
  check(!!App.state.blueprints['1,1'] && !App.state.blueprints['2,2'], 'Undo skipped the immediately preceding Blueprint state');
  App.redo();
  check(!!App.state.blueprints['1,1'] && !!App.state.blueprints['2,2'], 'Redo did not restore the state that was undone');

  // Cancelling Cut and Grab restores the lifted object instead of deleting it.
  reset({ '3,3': { floor: 'gen_floor', struct: 'door', rot: 1 } });
  App._doCut(3, 3, 3, 3);
  check(!App.state.blueprints['3,3'], 'Cut did not lift its source tile');
  App.cancelStampPlace();
  check(App.state.blueprints['3,3']?.struct === 'door' && App.state.blueprints['3,3']?.rot === 1, 'Cancelling Cut did not restore its source tile');

  reset({
    '4,4': { floor: null, struct: 'table2x2', inst: 'old' },
    '5,4': { floor: null, struct: 'table2x2', inst: 'old' },
  });
  App.grabObjectAt(4, 4);
  check(!App.state.blueprints['4,4'].struct && !App.state.blueprints['5,4'].struct, 'Grab did not lift the complete object');
  App.cancelStampPlace();
  check(App.state.blueprints['4,4']?.inst === 'old' && App.state.blueprints['5,4']?.inst === 'old', 'Cancelling Grab did not restore the complete object');

  reset({
    '6,6': { floor: null, struct: 'table1x2', inst: 'split' },
    '7,6': { floor: null, struct: 'table1x2', inst: 'split' },
  });
  App._doCut(6, 6, 6, 6);
  check(App.state.blueprints['6,6']?.inst === 'split' && App.state.blueprints['7,6']?.inst === 'split', 'A partial Cut fragmented a multi-cell object');

  // Stamp collision honours Force Replace and removes the complete old object.
  const oldTable = {
    '10,10': { floor: null, struct: 'table2x2', inst: 'old' },
    '11,10': { floor: null, struct: 'table2x2', inst: 'old' },
    '10,11': { floor: null, struct: 'table2x2', inst: 'old' },
    '11,11': { floor: null, struct: 'table2x2', inst: 'old' },
  };
  reset(oldTable);
  App._stampPlacing = { id: 's1', name: 'Door', w: 1, h: 1, cells: { '0,0': { floor: null, struct: 'door' } }, tags: {} };
  App.state.drawMode = 'stamp_place';
  App.placeStamp(10, 10);
  check(App.state.blueprints['10,10'].struct === 'table2x2' && /blocked/i.test(App._lastToast || ''), 'Stamp overwrote furniture while Force Replace was disabled');
  App.state.bpForceReplace = true;
  App.placeStamp(10, 10);
  check(App.state.blueprints['10,10'].struct === 'door', 'Force Replace did not place the new object');
  check(!App.state.blueprints['11,10'].struct && !App.state.blueprints['10,11'].struct && !App.state.blueprints['11,11'].struct, 'Force Replace left fragments of a multi-cell object');

  // Repeated stamp placements must receive distinct grouping ids.
  reset({});
  const groupedStamp = { id: 's2', name: 'Table', w: 2, h: 1, cells: {
    '0,0': { floor: null, struct: 'table1x2', inst: 'source' },
    '1,0': { floor: null, struct: 'table1x2', inst: 'source' },
  }, tags: {} };
  App._stampPlacing = groupedStamp;
  App.state.drawMode = 'stamp_place';
  App.placeStamp(1, 1);
  App.placeStamp(4, 1);
  check(App.state.blueprints['1,1'].inst === App.state.blueprints['2,1'].inst, 'One stamped object lost its grouping id');
  check(App.state.blueprints['1,1'].inst !== App.state.blueprints['4,1'].inst, 'Repeated stamps were incorrectly grouped together');

  // Bill costs count one grouped furniture object, not every occupied cell.
  App.allBuildings = [{ id: 'costly', costs: { Steel: 25 } }];
  reset({
    '1,1': { floor: null, struct: 'costly', inst: 'one' },
    '2,1': { floor: null, struct: 'costly', inst: 'one' },
    '4,1': { floor: null, struct: 'costly', inst: 'two' },
  });
  check(App.calculateBlueprintCosts().Steel === 50, 'Bill of Materials counted grouped furniture once per cell');
  App.allBuildings = ctx.PRESET_BUILDINGS;

  // Import bounds reject layouts that could force an enormous canvas allocation.
  let strictRejected = false;
  try { App._sanitizeBlueprintMap({ '999999,999999': { struct: 'door' } }, { strict: true }); }
  catch (_) { strictRejected = true; }
  check(strictRejected, 'Strict JSON import accepted an unbounded coordinate');
  const hugeXml = '<Blueprint><Blueprint><BuildableThings><li><ThingDef>Door</ThingDef><Position>(0, 0, 0)</Position></li><li><ThingDef>Door</ThingDef><Position>(9999, 0, 9999)</Position></li></BuildableThings><Name>Huge</Name></Blueprint></Blueprint>';
  check(!!App.parseBlueprintXML(hugeXml).error, 'XML import accepted an unbounded layout extent');

  // Room labels are escaped before they reach sidebar innerHTML.
  reset({});
  App.state.roomLabels.bad = { name: '<img src=x onerror=alert(1)>', type: 'custom', x: 0, y: 0 };
  App._getCurrentZoom = () => 1;
  App._zoomDisplayPercent = () => 100;
  App._isWidgetMode = () => false;
  const sidebar = App._blueprintSidebarHTML();
  check(!sidebar.includes('<img src=x') && sidebar.includes('&lt;img'), 'Room label HTML was rendered without escaping');

  return { name: 'blueprint safety and history', failures, total };
};
