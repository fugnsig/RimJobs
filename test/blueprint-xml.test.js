/**
 * Blueprints-mod .xml interop test.
 * Verifies buildBlueprintXML (grid -> mod XML) and parseBlueprintXML (mod XML ->
 * grid) round-trip vanilla items, preserve unknown/modded defs, and never throw
 * on garbage. Also runs against a real exported blueprint if present.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { loadScripts } = require('./_harness');

module.exports = function run() {
  let failures = 0, total = 0;
  const fail = (m) => { failures++; console.log('  FAIL', m); };

  const ctx = loadScripts(['data.js', 'app-blueprint.js'], {
    App: { state: { blueprints: {} } },
    document: { getElementById: () => null },
    window: {},
  });
  const App = ctx.App;
  App.allBuildings = ctx.PRESET_BUILDINGS; // getter lives in app.js (not loaded)

  // -- Round-trip: a small vanilla layout --
  total++;
  const grid = {
    '0,0': { floor: 'gen_floor', struct: 'gen_wall' },   // Concrete + Wall
    '1,0': { floor: 'floor_wood', struct: 'door' },      // WoodPlankFloor + Door
    '2,0': { floor: null, struct: 'solar' },             // SolarGenerator
    '0,1': { floor: 'floor_sterile', struct: null },     // SterileTile
  };
  try {
    const xml = App.buildBlueprintXML(grid);
    if (!xml.includes('<ThingDef>Wall</ThingDef>')) fail('[roundtrip] missing Wall');
    if (!xml.includes('<Stuff>BlocksGranite</Stuff>')) fail('[roundtrip] missing Wall Stuff');
    if (!xml.includes('<ThingDef>SolarGenerator</ThingDef>')) fail('[roundtrip] missing Solar');
    if (xml.includes('<Stuff>') && xml.match(/<ThingDef>SolarGenerator<\/ThingDef>\s*<Stuff>/)) fail('[roundtrip] Solar should have no Stuff');
    if (!xml.includes('<TerrainDef>Concrete</TerrainDef>')) fail('[roundtrip] missing Concrete terrain');
    if (!xml.includes('<TerrainDef>WoodPlankFloor</TerrainDef>')) fail('[roundtrip] missing wood terrain');

    const back = App.parseBlueprintXML(xml);
    // 3 structs (Wall, Door, Solar), 3 terrains (Concrete, Wood, Sterile)
    if (back.stats.placed !== 3) fail(`[roundtrip] placed=${back.stats.placed} expected 3`);
    if (back.stats.terrain !== 3) fail(`[roundtrip] terrain=${back.stats.terrain} expected 3`);
    if (back.stats.unknown !== 0) fail(`[roundtrip] unknown=${back.stats.unknown} expected 0`);
    // The wall+concrete cell must come back mapped to the same palette ids
    const wallCell = Object.values(back.blueprints).find(c => c.struct === 'gen_wall' && c.floor === 'gen_floor');
    if (!wallCell) fail('[roundtrip] wall/concrete cell not recovered');
    const doorCell = Object.values(back.blueprints).find(c => c.struct === 'door');
    if (!doorCell || doorCell.floor !== 'floor_wood') fail('[roundtrip] door/wood cell not recovered');
  } catch (e) { fail('[roundtrip] threw ' + e.message); }

  // -- Rotation footprint: a 1x2 bed must occupy 2 cells in the CORRECT direction
  //    for every facing, and never collide with a neighbour (regression: N/S-facing
  //    furniture was placed on the wrong tiles and could collapse to 1x1). --
  const bedXML = (rot, px, pz) =>
    `<li>\n<ThingDef>Bed</ThingDef>\n<Position>(${px}, 0, ${pz})</Position>\n<Rotation>${rot}</Rotation>\n</li>`;
  const cellsOf = (bp) => Object.keys(bp).filter(k => bp[k] && bp[k].struct).sort();
  const bedCase = (label, rot, expectShape) => {
    total++;
    try {
      // place a single bed far from origin so centring can't clip
      const xml = `<Blueprint><BuildableThings>\n${bedXML(rot, 10, 10)}\n</BuildableThings></Blueprint>`;
      const r = App.parseBlueprintXML(xml);
      const cells = cellsOf(r.blueprints);
      if (cells.length !== 2) return fail(`[bed-rot ${label}] occupied ${cells.length} cells, expected 2 (${cells.join(' ')})`);
      // derive the shape: the two grid keys must differ by exactly 1 along ONE axis
      const [[ax, ay], [bx, by]] = cells.map(k => k.split(',').map(Number));
      const horiz = (ay === by && Math.abs(ax - bx) === 1);
      const vert = (ax === bx && Math.abs(ay - by) === 1);
      if (expectShape === 'horiz' && !horiz) fail(`[bed-rot ${label}] expected horizontal pair, got ${cells.join(' ')}`);
      if (expectShape === 'vert' && !vert) fail(`[bed-rot ${label}] expected vertical pair, got ${cells.join(' ')}`);
      if (r.stats.placed !== 1) fail(`[bed-rot ${label}] placed=${r.stats.placed} expected 1 object`);
    } catch (e) { fail(`[bed-rot ${label}] threw ${e.message}`); }
  };
  bedCase('north', 0, 'vert');   // N/S facing -> 2 cells stacked vertically (the bug case)
  bedCase('east', 1, 'horiz');   // E/W facing -> 2 cells side by side
  bedCase('south', 2, 'vert');
  bedCase('west', 3, 'horiz');

  // Two N/S-facing beds packed side-by-side must NOT collide: 2 objects, 4 cells.
  total++;
  try {
    const xml = `<Blueprint><BuildableThings>\n${bedXML(0, 10, 10)}\n${bedXML(0, 11, 10)}\n</BuildableThings></Blueprint>`;
    const r = App.parseBlueprintXML(xml);
    const cells = cellsOf(r.blueprints);
    if (cells.length !== 4) fail(`[bed-pack] adjacent N/S beds occupy ${cells.length} cells, expected 4 (collision/collapse) ${cells.join(' ')}`);
    if (r.stats.placed !== 2) fail(`[bed-pack] placed=${r.stats.placed} expected 2`);
  } catch (e) { fail('[bed-pack] threw ' + e.message); }

  // Directional check (the actual original bug): a North-facing 1x2 bed extends
  // NORTH (+z) from its Position, not south. Co-locate a terrain marker on the bed's
  // Position cell to anchor the coordinate frame, then assert the 2nd struct cell is
  // north of it. Pre-fix this grew south and is what overwrote neighbours.
  total++;
  try {
    const xml = `<Blueprint><BuildableThings>\n` +
      `<li><ThingDef>Bed</ThingDef><Position>(10, 0, 10)</Position><Rotation>0</Rotation></li>\n` +
      `<li><TerrainDef>Concrete</TerrainDef><Position>(10, 0, 10)</Position></li>\n` +
      `</BuildableThings></Blueprint>`;
    const r = App.parseBlueprintXML(xml);
    const structCells = Object.keys(r.blueprints).filter(k => r.blueprints[k].struct);
    const anchor = structCells.find(k => r.blueprints[k].floor); // shares the terrain cell
    const other = structCells.find(k => !r.blueprints[k].floor);
    if (structCells.length !== 2 || !anchor || !other) {
      fail(`[bed-dir] expected 2 struct cells incl. one on the terrain anchor; got ${structCells.join(' ')}`);
    } else {
      const [ax, ay] = anchor.split(',').map(Number), [ox, oy] = other.split(',').map(Number);
      if (!(ax === ox && oy === ay - 1)) fail(`[bed-dir] N-facing bed must extend NORTH: other gy=${oy} should be anchor gy-1=${ay - 1} (anchor=${anchor} other=${other})`);
    }
  } catch (e) { fail('[bed-dir] threw ' + e.message); }

  // -- RimWorld occupied-rect math (authoritative, from Verse/GenAdj): a 2x2 bed
  //    extends NE/SE/SW/NW for N/E/S/W facing; a 1x2 bed sits on its anchor + the
  //    cell toward its facing. Even-sized footprints shift per rotation. --
  const rectEq = (label, got, exp) => {
    total++;
    if (got.x0 !== exp[0] || got.x1 !== exp[1] || got.z0 !== exp[2] || got.z1 !== exp[3])
      fail(`[occ ${label}] got (${got.x0},${got.x1},${got.z0},${got.z1}) expected (${exp.join(',')})`);
  };
  rectEq('2x2 N', App._occupiedRectLocal(10, 10, 0, 2, 2), [10, 11, 10, 11]);
  rectEq('2x2 E', App._occupiedRectLocal(10, 10, 1, 2, 2), [10, 11, 9, 10]);
  rectEq('2x2 S', App._occupiedRectLocal(10, 10, 2, 2, 2), [9, 10, 9, 10]);
  rectEq('2x2 W', App._occupiedRectLocal(10, 10, 3, 2, 2), [9, 10, 10, 11]);
  rectEq('1x2 N', App._occupiedRectLocal(10, 10, 0, 1, 2), [10, 10, 10, 11]);
  rectEq('1x2 E', App._occupiedRectLocal(10, 10, 1, 1, 2), [10, 11, 10, 10]);
  rectEq('1x2 S', App._occupiedRectLocal(10, 10, 2, 1, 2), [10, 10, 9, 10]);
  rectEq('1x2 W', App._occupiedRectLocal(10, 10, 3, 1, 2), [9, 10, 10, 10]);
  rectEq('1x1 S', App._occupiedRectLocal(5, 5, 2, 1, 1), [5, 5, 5, 5]); // 1x1 never shifts

  // Inverse identity: Position -> occupied rect SW corner -> Position, for every
  // size & facing (guarantees export round-trips with import).
  for (const [w, h] of [[1, 1], [1, 2], [2, 2], [2, 4], [3, 3], [4, 4]]) {
    for (let rot = 0; rot < 4; rot++) {
      total++;
      const r = App._occupiedRectLocal(50, 50, rot, w, h);
      const p = App._positionFromRect(r.x0, r.z0, rot, w, h);
      if (p.x !== 50 || p.z !== 50) fail(`[occ-inv ${w}x${h} rot${rot}] -> (${p.x},${p.z}) expected (50,50)`);
    }
  }

  // A south-facing (rot 2) 2x2 bed extends SW from its Position; a wall directly
  // NORTH of the Position must stay an intact, separate wall (regression: the bed
  // used to grow NE and drop 2 of its tiles onto that wall).
  total++;
  try {
    const xml = `<Blueprint><BuildableThings>\n` +
      `<li><ThingDef>DoubleBed</ThingDef><Position>(20, 0, 20)</Position><Rotation>2</Rotation></li>\n` +
      `<li><ThingDef>Wall</ThingDef><Position>(20, 0, 21)</Position></li>\n` +
      `</BuildableThings></Blueprint>`;
    const r = App.parseBlueprintXML(xml);
    const structCells = Object.keys(r.blueprints).filter(k => r.blueprints[k].struct);
    if (structCells.length !== 5) fail(`[bed-wall] expected 5 struct cells (4 bed + 1 wall), got ${structCells.length}: ${structCells.join(' ')}`);
    if (r.stats.placed !== 2) fail(`[bed-wall] placed=${r.stats.placed} expected 2`);
    // the bed must occupy exactly 4 cells (a full 2x2), proving none were lost to the wall
    const bedCells = structCells.filter(k => r.blueprints[k].struct !== 'gen_wall');
    if (bedCells.length !== 4) fail(`[bed-wall] bed occupies ${bedCells.length} cells, expected 4`);
  } catch (e) { fail('[bed-wall] threw ' + e.message); }

  // Per-OBJECT facing arrows: two identical beds side by side must be distinct
  // objects (different instance ids) so each keeps its own arrow; a single bed's
  // tiles share one id (one arrow). Regression: arrows were suppressed whenever a
  // neighbour shared the same struct id, dropping the arrow on adjacent twins.
  total++;
  try {
    const bedXML = (x, z, rot) => `<li><ThingDef>Bed</ThingDef><Position>(${x}, 0, ${z})</Position><Rotation>${rot}</Rotation></li>`;
    // two E-facing 1x2 beds on separate rows (no overlap)
    const xml = `<Blueprint><BuildableThings>${bedXML(10, 10, 1)}${bedXML(10, 12, 1)}</BuildableThings></Blueprint>`;
    const r = App.parseBlueprintXML(xml);
    const structCells = Object.values(r.blueprints).filter(c => c.struct);
    const insts = new Set(structCells.map(c => c.inst).filter(Boolean));
    if (insts.size !== 2) fail(`[arrow-inst] expected 2 distinct object ids for 2 beds, got ${insts.size}`);
    if (r.stats.placed !== 2) fail(`[arrow-inst] placed=${r.stats.placed} expected 2`);
    // every tile of each bed carries an inst (so _sameObject works); none left bare
    if (structCells.some(c => c.inst == null)) fail('[arrow-inst] a multi-cell bed tile is missing its instance id');
    // _sameObject: same id -> grouped; different id -> not; missing id -> not
    const ids = [...insts];
    if (!App._sameObject({ struct: 'x', inst: ids[0] }, { struct: 'x', inst: ids[0] })) fail('[arrow-inst] same id should group');
    if (App._sameObject({ struct: 'x', inst: ids[0] }, { struct: 'x', inst: ids[1] })) fail('[arrow-inst] different ids must NOT group');
    if (App._sameObject({ struct: 'x' }, { struct: 'x' })) fail('[arrow-inst] no ids (1x1 twins) must NOT group');
  } catch (e) { fail('[arrow-inst] threw ' + e.message); }

  // Grouped-tile tooltip must report the ACTUAL placed footprint (bounding box of the
  // object's cells), not vanillaDefSize - which returns 1x1 when the modded size table
  // isn't loaded (e.g. after a reload without re-scanning). Regression: showed 1x1.
  total++;
  try {
    ctx.setModDefSizes({ TestBigBed: [2, 2] });
    const xml = `<Blueprint><BuildableThings><li><ThingDef>TestBigBed</ThingDef><Position>(5, 0, 5)</Position><Rotation>0</Rotation></li></BuildableThings></Blueprint>`;
    const r = App.parseBlueprintXML(xml);
    App.state.blueprints = r.blueprints;
    ctx.setModDefSizes({}); // simulate a reload where modded sizes aren't loaded
    const key = Object.keys(r.blueprints).find(k => r.blueprints[k].struct);
    const [tx, ty] = key.split(',').map(Number);
    const tip = App._blueprintTileTipHTML(r.blueprints[key], tx, ty);
    if (!/2&times;2/.test(tip)) fail(`[tip-size] expected 2×2 from placed footprint, got: ${tip}`);
    if (/1&times;1/.test(tip)) fail('[tip-size] tooltip wrongly shows 1x1');
    App.state.blueprints = {};
  } catch (e) { fail('[tip-size] threw ' + e.message); }

  // Object placement uses the building's footprint: explicit w/h (custom objects) >
  // def-size > 1x1. Regression: custom / stale-modded objects painted as 1x1.
  total++;
  try {
    const bs = (b) => JSON.stringify(App._buildingSize(b));
    if (bs({ w: 3, h: 2 }) !== '[3,2]') fail('[bsize] explicit w/h not used');
    if (bs({ def: 'DoubleBed' }) !== '[2,2]') fail('[bsize] def-size not used');
    if (bs({}) !== '[1,1]') fail('[bsize] fallback should be 1x1');
    // place a custom 3x2 object -> 6 cells (was 1 before the fix)
    App.allBuildings = ctx.PRESET_BUILDINGS.concat([{ id: 'bld_test', label: 'Big', layer: 'struct', w: 3, h: 2, shape: 'square' }]);
    App.state.blueprints = {}; App.state.activeTool = 'bld_test'; App.state.blueprintRot = 0; App.state.activeLayer = 'struct';
    App._writeTile(2, 2, false);
    const placed = Object.keys(App.state.blueprints).filter(k => App.state.blueprints[k].struct);
    if (placed.length !== 6) fail(`[bsize-place] custom 3x2 placed ${placed.length} cells, expected 6`);
    App.allBuildings = ctx.PRESET_BUILDINGS; App.state.blueprints = {}; App.state.activeTool = 'gen_wall';
  } catch (e) { fail('[bsize] threw ' + e.message); }

  // Placement mode toggle: default blocks overlap (collision); force-replace overwrites
  // the overlapped object wholesale. Right-click always deletes the whole object.
  total++;
  try {
    App.allBuildings = ctx.PRESET_BUILDINGS.concat([{ id: 'bld_2x2', label: 'Box', layer: 'struct', w: 2, h: 2, shape: 'square' }]);
    App.state.activeTool = 'bld_2x2'; App.state.blueprintRot = 0; App.state.activeLayer = 'struct';

    // Default (force-replace OFF): overlapping placement is BLOCKED, original intact.
    App.state.bpForceReplace = false; App.state.blueprints = {};
    App._writeTile(5, 5, false);          // A: (5,5),(6,5),(5,6),(6,6)
    const instA = App.state.blueprints['5,5'].inst;
    App._writeTile(6, 6, false);          // overlaps -> blocked
    let s = Object.keys(App.state.blueprints).filter(k => App.state.blueprints[k].struct);
    if (s.length !== 4) fail(`[block] overlap not blocked: ${s.length} cells`);
    if (App.state.blueprints['5,5'].inst !== instA) fail('[block] original object altered');
    if (App.state.blueprints['7,7']) fail('[block] blocked placement wrote cells');
    if (!App._footprintCollides(6, 6, 2, 2)) fail('[block] _footprintCollides should be true');

    // Force-replace ON: old object removed wholesale, new one placed (no fragment).
    App.state.bpForceReplace = true; App.state.blueprints = {};
    App._writeTile(5, 5, false);
    App._writeTile(6, 6, false);
    s = Object.keys(App.state.blueprints).filter(k => App.state.blueprints[k].struct);
    if (s.length !== 4) fail(`[replace] expected 4 struct cells, got ${s.length}: ${s.sort().join(' ')}`);
    if (App.state.blueprints['5,5'] && App.state.blueprints['5,5'].struct) fail('[replace] fragment left at 5,5');
    if (!(App.state.blueprints['7,7'] && App.state.blueprints['7,7'].struct)) fail('[replace] new object not placed at 7,7');
    if (new Set(s.map(k => App.state.blueprints[k].inst)).size !== 1) fail('[replace] new object not a single instance');

    // Right-click deletes the WHOLE object regardless of the flag.
    App.state.bpForceReplace = false; App.state.blueprints = {}; App._writeTile(3, 3, false);
    App._writeTile(4, 4, true);
    if (Object.keys(App.state.blueprints).filter(k => App.state.blueprints[k].struct).length !== 0) fail('[rdel] whole object not deleted');
    App.allBuildings = ctx.PRESET_BUILDINGS; App.state.blueprints = {}; App.state.activeTool = 'gen_wall'; App.state.bpForceReplace = false;
  } catch (e) { fail('[place-mode] threw ' + e.message); }

  // Grab & move: picks up the whole object, drops it elsewhere keeping ONE instance id.
  total++;
  try {
    App._updateBill = () => {}; App.renderBlueprintSidebar = () => {}; App._canvasFullDraw = () => {};
    App.triggerAutoSave = () => {}; App.toast = () => {}; App.recordBlueprintHistory = () => {}; App._snapToGrid = (v) => v; // deterministic drop, no DOM
    App.GRID_W = 60; App.GRID_H = 60;
    App.allBuildings = ctx.PRESET_BUILDINGS.concat([{ id: 'bld_2x2', label: 'Box', layer: 'struct', w: 2, h: 2, shape: 'square' }]);
    App.state.bpForceReplace = false; App.state.blueprints = {}; App.state.roomLabels = {}; App.state.activeTool = 'bld_2x2'; App.state.blueprintRot = 0; App.state.activeLayer = 'struct';
    App._writeTile(5, 5, false);             // 2x2 at (5,5)..(6,6)
    App.enterGrabMode();
    App.grabObjectAt(5, 5);                   // lift it
    if (Object.keys(App.state.blueprints).filter(k => App.state.blueprints[k].struct).length !== 0) fail('[grab] object not lifted off grid');
    if (!(App._stampPlacing && App._stampPlacing._grab)) fail('[grab] no grab clipboard created');
    if (App.state.drawMode !== 'stamp_place') fail('[grab] should be in place mode while moving');
    App.placeStamp(20, 20);                   // drop it
    const dropped = Object.keys(App.state.blueprints).filter(k => App.state.blueprints[k].struct);
    if (dropped.length !== 4) fail(`[grab] dropped object should be 4 cells, got ${dropped.length}: ${dropped.sort().join(' ')}`);
    if (new Set(dropped.map(k => App.state.blueprints[k].inst)).size !== 1) fail('[grab] dropped object lost its single instance id');
    if (App.state.drawMode !== 'grab') fail('[grab] should return to grab mode after dropping');
    App.allBuildings = ctx.PRESET_BUILDINGS; App.state.blueprints = {}; App.state.activeTool = 'gen_wall'; App.state.drawMode = 'point'; delete App._stampPlacing;
  } catch (e) { fail('[grab] threw ' + e.message); }

  // -- Unknown/modded defs are preserved on the cell and re-export unchanged --
  total++;
  try {
    const modXml = `<Blueprint><Blueprint>
      <BuildableThings><li><ThingDef>DankPyon_RawhideRack</ThingDef><Stuff>DankPyon_RawWood</Stuff><Position>(3, 0, 4)</Position></li></BuildableThings>
      <Terrain><li><TerrainDef>VFEArch_PlayerPackedDirt</TerrainDef><Position>(3, 0, 4)</Position></li></Terrain>
    </Blueprint></Blueprint>`;
    const r = App.parseBlueprintXML(modXml);
    if (r.stats.unknown !== 2) fail(`[modded] unknown=${r.stats.unknown} expected 2`);
    const cell = Object.values(r.blueprints)[0];
    if (!cell || cell.structDef !== 'DankPyon_RawhideRack') fail('[modded] structDef not preserved');
    if (cell.floorDef !== 'VFEArch_PlayerPackedDirt') fail('[modded] floorDef not preserved');
    // Re-export must keep the original modded defs
    const reXml = App.buildBlueprintXML(r.blueprints);
    if (!reXml.includes('DankPyon_RawhideRack')) fail('[modded] re-export lost ThingDef');
    if (!reXml.includes('DankPyon_RawWood')) fail('[modded] re-export lost Stuff');
    if (!reXml.includes('VFEArch_PlayerPackedDirt')) fail('[modded] re-export lost TerrainDef');
  } catch (e) { fail('[modded] threw ' + e.message); }

  // -- Garbage / edge inputs never throw --
  const safeParse = (label, x) => {
    total++;
    try { const r = App.parseBlueprintXML(x); if (!r || typeof r.blueprints !== 'object') fail(`[${label}] bad shape`); }
    catch (e) { fail(`[${label}] threw ${e.message}`); }
  };
  safeParse('empty', '');
  safeParse('null', null);
  safeParse('garbage', 'not xml <<<');
  safeParse('no-positions', '<BuildableThings><li><ThingDef>Wall</ThingDef></li></BuildableThings>');
  safeParse('bad-position', '<BuildableThings><li><ThingDef>Wall</ThingDef><Position>(a,b,c)</Position></li></BuildableThings>');

  total++;
  try { if (App.buildBlueprintXML({}) !== '') fail('[empty-grid] should export empty string'); }
  catch (e) { fail('[empty-grid] threw ' + e.message); }

  // -- buildBlueprintXML tolerates corrupt grids --
  const safeBuild = (label, g) => {
    total++;
    try { const x = App.buildBlueprintXML(g); if (typeof x !== 'string') fail(`[${label}] not string`); }
    catch (e) { fail(`[${label}] threw ${e.message}`); }
  };
  safeBuild('null-grid', null);
  safeBuild('null-cells', { '0,0': null, '1,1': 'x', '2,2': 42 });
  safeBuild('bad-keys', { 'x,y': { struct: 'gen_wall' }, '__proto__': { struct: 'door' }, '1.5,2': {} });
  safeBuild('unknown-building-id', { '0,0': { struct: 'no_such_building', floor: 'also_missing' } });
  safeBuild('huge-coords', { '999999,-999999': { struct: 'gen_wall' } });

  // -- XML escaping: a def with special chars must not break re-parse --
  total++;
  try {
    const dirty = { '0,0': { struct: 'gen_wall', structDef: 'Mod<&>"Def', structStuff: 'A&B' } };
    const x = App.buildBlueprintXML(dirty);
    if (/<ThingDef>Mod<&>/.test(x)) fail('[escape] raw < or & leaked into output');
    if (!x.includes('&lt;') || !x.includes('&amp;')) fail('[escape] expected entities');
    const r = App.parseBlueprintXML(x);
    if (r.stats.placed !== 1) fail(`[escape] re-parse placed=${r.stats.placed}`);
  } catch (e) { fail('[escape] threw ' + e.message); }

  // -- malformed <li> entries never throw and are skipped --
  const safeParse2 = (label, x, expectItems) => {
    total++;
    try {
      const r = App.parseBlueprintXML(x);
      const n = r.stats.placed + r.stats.terrain;
      if (expectItems != null && n !== expectItems) fail(`[${label}] items=${n} expected ${expectItems}`);
    } catch (e) { fail(`[${label}] threw ${e.message}`); }
  };
  safeParse2('li-no-def', '<BuildableThings><li><Position>(1, 0, 2)</Position></li></BuildableThings>', 0);
  safeParse2('li-both-defs', '<BuildableThings><li><ThingDef>Wall</ThingDef><TerrainDef>Concrete</TerrainDef><Position>(0, 0, 0)</Position></li></BuildableThings>', 1);
  safeParse2('dup-positions', '<BuildableThings><li><ThingDef>Wall</ThingDef><Position>(0, 0, 0)</Position></li><li><ThingDef>Door</ThingDef><Position>(0, 0, 0)</Position></li></BuildableThings>', 2);
  safeParse2('weird-spacing', '<BuildableThings><li><ThingDef>Wall</ThingDef><Position>(  -3 ,0,  7 )</Position></li></BuildableThings>', 1);

  // -- Stress: a large generated grid round-trips without throwing --
  total++;
  try {
    const big = {};
    for (let i = 0; i < 60; i++) for (let j = 0; j < 60; j++) big[i + ',' + j] = { floor: 'gen_floor', struct: (i + j) % 2 ? 'gen_wall' : 'door' };
    const x = App.buildBlueprintXML(big);
    const r = App.parseBlueprintXML(x);
    if (r.stats.placed !== 3600 || r.stats.terrain !== 3600) fail(`[stress] placed=${r.stats.placed} terrain=${r.stats.terrain}`);
  } catch (e) { fail('[stress] threw ' + e.message); }

  // -- Imported-def palette helpers (distinct colours + identification) --
  total++;
  try {
    App.state.customBuildings = {};
    const c1 = App._defColour('DankPyon_RawhideRack', 'struct');
    const c2 = App._defColour('DankPyon_RawhideRack', 'struct');
    const c3 = App._defColour('VFEArch_PlayerPackedDirt', 'floor');
    if (!/^hsl\(/.test(c1)) fail('[defColour] not hsl');
    if (c1 !== c2) fail('[defColour] not stable');
    if (c1 === c3) fail('[defColour] two different defs share a colour');
    // No throw on odd input
    App._defColour(42, 'struct'); App._defColour('', 'floor');

    const id = App._importedBuildingId('DankPyon_RawhideRack', 'DankPyon_RawWood', 'struct');
    if (!id || !id.startsWith('bp_')) fail('[importedId] bad id');
    if (/[^\w]/.test(id)) fail('[importedId] id not sanitised');
    const b = App.state.customBuildings[id];
    if (!b || b.def !== 'DankPyon_RawhideRack' || b.stuff !== 'DankPyon_RawWood' || b.layer !== 'struct') fail('[importedId] entry wrong');
    if (!/^hsl\(/.test(b.color)) fail('[importedId] no colour');
    // Dedupe: same def reuses the same entry
    const id2 = App._importedBuildingId('DankPyon_RawhideRack', 'DankPyon_RawWood', 'struct');
    if (id2 !== id || Object.keys(App.state.customBuildings).length !== 1) fail('[importedId] did not dedupe');
    // Floor layer
    const fid = App._importedBuildingId('VFEArch_PlayerPackedDirt', null, 'floor');
    if (App.state.customBuildings[fid].layer !== 'floor') fail('[importedId] floor layer wrong');
  } catch (e) { fail('[imported-helpers] threw ' + e.message); }

  // -- Two-line tooltip + facing --
  total++;
  try {
    if (App._blueprintTileTipHTML(null) !== '') fail('[tip] null should be empty');
    if (App._blueprintTileTipHTML({}) !== '') fail('[tip] empty cell should be empty');
    const html = App._blueprintTileTipHTML({ struct: 'bed', floor: 'gen_floor', rot: 1 });
    if (!html.includes('Bed') || !html.toLowerCase().includes('floor')) fail('[tip] missing names: ' + html);
    if ((html.match(/bp-tip-line/g) || []).length !== 2) fail('[tip] expected 2 lines');
    if (!html.includes('bp-tip-face') || !html.includes('E')) fail('[tip] facing indicator missing (rot 1 = East)');
    if (!html.includes('bp-tip-size') || !html.includes('1&times;2')) fail('[tip] tile size missing (bed should be 1x2)');
    // Floor-only cell -> one line, no facing
    const floorOnly = App._blueprintTileTipHTML({ floor: 'floor_wood' });
    if ((floorOnly.match(/bp-tip-line/g) || []).length !== 1 || floorOnly.includes('bp-tip-face')) fail('[tip] floor-only wrong');
  } catch (e) { fail('[tip] threw ' + e.message); }

  // -- Facing + rotate --
  total++;
  try {
    if (App._facing(0).letter !== 'N' || App._facing(1).letter !== 'E' || App._facing(2).letter !== 'S' || App._facing(3).letter !== 'W') fail('[facing] wrong compass');
    if (App._facing(5).letter !== 'E') fail('[facing] does not wrap'); // 5 % 4 = 1 = E
    App.renderBlueprintSidebar = () => {}; App.toast = () => {};
    App.state.blueprintRot = 0;
    App.rotateBlueprintTool(1); if (App.state.blueprintRot !== 1) fail('[rotate] +1 failed');
    App.rotateBlueprintTool(1); App.rotateBlueprintTool(1); App.rotateBlueprintTool(1);
    if (App.state.blueprintRot !== 0) fail('[rotate] did not wrap to 0');
    // Rotation round-trips on a single directional object
    const r = App.parseBlueprintXML('<BuildableThings><li><ThingDef>Door</ThingDef><Rotation>3</Rotation><Position>(0, 0, 0)</Position></li></BuildableThings>');
    const cell = Object.values(r.blueprints)[0];
    if (cell.rot !== 3) fail('[rotate] import did not store rot');
    const xml = App.buildBlueprintXML(r.blueprints);
    if (!xml.includes('<Rotation>3</Rotation>')) fail('[rotate] export did not emit stored rotation');
  } catch (e) { fail('[rotate] threw ' + e.message); }

  // -- Palette category resolver --
  total++;
  try {
    const cat = (id, extra) => App._buildingCategory(Object.assign({ id }, extra));
    if (App._buildingCategory({ id: 'gen_wall' }) !== 'Structure') fail('[category] wall not Structure');
    if (App._buildingCategory({ id: 'gen_floor', layer: 'floor' }) !== 'Floors') fail('[category] floor not Floors');
    if (cat('bed') !== 'Furniture') fail('[category] bed not Furniture');
    if (cat('solar') !== 'Power') fail('[category] solar not Power');
    if (cat('zzz', { modSource: 'Imported blueprint' }) !== 'Imported') fail('[category] imported');
    if (cat('zzz', { modSource: 'User' }) !== 'Custom') fail('[category] custom');
    if (cat('mystery') !== 'Other') fail('[category] unknown not Other');
    if (App._buildingCategory(null) !== 'Other') fail('[category] null not Other');
  } catch (e) { fail('[category] threw ' + e.message); }

  // -- Eyedropper pick --
  total++;
  try {
    App.renderBlueprintSidebar = () => {};
    App.toast = () => {};
    App.state.activeTool = 'gen_floor';
    App.state.blueprints = { '5,5': { struct: 'door', floor: 'floor_wood' }, '6,6': { floor: 'floor_sterile', struct: null }, '7,7': { struct: null, floor: null } };
    if (App.pickTileAt(5, 5) !== true || App.state.activeTool !== 'door') fail('[pick] did not adopt struct');
    if (App.pickTileAt(6, 6) !== true || App.state.activeTool !== 'floor_sterile') fail('[pick] did not adopt floor');
    if (App.pickTileAt(7, 7) !== false) fail('[pick] empty cell should return false');
    if (App.pickTileAt(9, 9) !== false) fail('[pick] missing cell should return false');
  } catch (e) { fail('[pick] threw ' + e.message); }

  // -- Category collapse logic --
  total++;
  try {
    App.renderBlueprintSidebar = () => {};
    App.state.blueprintCatCollapsed = {};
    const cats = App._blueprintCategoriesPresent();
    if (!cats.length || cats[0] !== 'Floors') fail('[collapse] Floors should sort first: ' + cats.join());
    App.toggleBlueprintCat('Floors');
    if (App.state.blueprintCatCollapsed.Floors !== true) fail('[collapse] toggle on failed');
    App.toggleBlueprintCat('Floors');
    if (App.state.blueprintCatCollapsed.Floors !== false) fail('[collapse] toggle off failed');
    // collapse-all then expand-all
    App.toggleBlueprintCatsAll();
    if (cats.some(c => !App.state.blueprintCatCollapsed[c])) fail('[collapse] collapse-all left one open');
    App.toggleBlueprintCatsAll();
    if (cats.some(c => App.state.blueprintCatCollapsed[c])) fail('[collapse] expand-all left one closed');
    // tolerate corrupt state
    App.state.blueprintCatCollapsed = 'corrupt';
    App.toggleBlueprintCat('Power');
    if (typeof App.state.blueprintCatCollapsed !== 'object') fail('[collapse] did not repair corrupt state');
  } catch (e) { fail('[collapse] threw ' + e.message); }

  // -- Multi-cell objects: merge on export, expand on import --
  const countTag = (xml, tag, val) => (xml.match(new RegExp('<' + tag + '>' + val + '<\\/' + tag + '>', 'g')) || []).length;
  total++;
  try {
    // A 2x2 table painted across 4 cells must export as ONE Table2x2c, not four.
    const grid = { '0,0': { struct: 'table2x2' }, '1,0': { struct: 'table2x2' }, '0,1': { struct: 'table2x2' }, '1,1': { struct: 'table2x2' } };
    const xml = App.buildBlueprintXML(grid);
    if (countTag(xml, 'ThingDef', 'Table2x2c') !== 1) fail('[multicell] 2x2 table did not merge to 1 (got ' + countTag(xml, 'ThingDef', 'Table2x2c') + ')');
  } catch (e) { fail('[multicell-merge] threw ' + e.message); }

  total++;
  try {
    // Importing one Table2x2c must fill its 2x2 footprint (4 cells), count once.
    const r = App.parseBlueprintXML('<BuildableThings><li><ThingDef>Table2x2c</ThingDef><Position>(5, 0, 5)</Position></li></BuildableThings>');
    const tableCells = Object.values(r.blueprints).filter(c => c.struct === 'table2x2').length;
    if (tableCells !== 4) fail('[multicell] import did not expand to 4 cells (got ' + tableCells + ')');
    if (r.stats.placed !== 1) fail('[multicell] import placed=' + r.stats.placed + ' expected 1');
    // Round-trip stability: import -> grid -> export -> 1 li -> re-import -> 4 cells
    const r2 = App.parseBlueprintXML(App.buildBlueprintXML(r.blueprints));
    if (r2.stats.placed !== 1) fail('[multicell] round-trip placed=' + r2.stats.placed);
    if (Object.values(r2.blueprints).filter(c => c.struct === 'table2x2').length !== 4) fail('[multicell] round-trip lost footprint');
  } catch (e) { fail('[multicell-expand] threw ' + e.message); }

  total++;
  try {
    // Rotation: a 1x2 table rotated 90deg fills a 2x1 footprint.
    const r = App.parseBlueprintXML('<BuildableThings><li><ThingDef>Table1x2c</ThingDef><Rotation>1</Rotation><Position>(0, 0, 0)</Position></li></BuildableThings>');
    const cells = Object.keys(r.blueprints);
    if (cells.length !== 2) fail('[multicell-rot] expected 2 cells, got ' + cells.length);
    // both cells on the same row (same y), differing x  -> 2 wide
    const ys = new Set(cells.map(k => k.split(',')[1]));
    if (ys.size !== 1) fail('[multicell-rot] rotated footprint not horizontal');
  } catch (e) { fail('[multicell-rot] threw ' + e.message); }

  // -- Colour / shape overrides + appearance helpers --
  total++;
  try {
    if (App._hexForInput('#a1b2c3') !== '#a1b2c3') fail('[hex] passthrough');
    if (App._hexForInput('#abc') !== '#aabbcc') fail('[hex] 3-digit expand');
    if (App._hexForInput('hsl(10,50%,50%)') !== '#888888') fail('[hex] hsl fallback');
    if (App._hexForInput(null) !== '#888888') fail('[hex] null fallback');

    App._refreshCaches = () => {}; App._canvasFullDraw = () => {}; App.renderBlueprintSidebar = () => {}; App.toast = () => {}; App.triggerAutoSave = () => {};
    App.state.buildingOverrides = {};
    App.setBuildingColor('gen_wall', '#ff0000');
    if (App.state.buildingOverrides.gen_wall.color !== '#ff0000') fail('[override] colour not stored');
    App.setBuildingShape('gen_wall', 'circle');
    if (App.state.buildingOverrides.gen_wall.shape !== 'circle') fail('[override] shape not stored');
    if (App.state.buildingOverrides.gen_wall.color !== '#ff0000') fail('[override] shape clobbered colour');
    // corrupt override map self-repairs
    App.state.buildingOverrides = 'bad';
    App.setBuildingColor('door', '#00ff00');
    if (typeof App.state.buildingOverrides !== 'object' || App.state.buildingOverrides.door.color !== '#00ff00') fail('[override] did not repair');

    App.state.settings = {};
    App.toggleFacingArrows();
    if (App.state.settings.bpFacingArrows !== false) fail('[facing-toggle] first toggle should turn off (default on)');
    App.toggleFacingArrows();
    if (App.state.settings.bpFacingArrows !== true) fail('[facing-toggle] second toggle should turn on');
  } catch (e) { fail('[appearance] threw ' + e.message); }

  // -- Canvas draw helpers never throw (fake 2D context) --
  total++;
  try {
    const noop = () => {};
    const ctx = { save: noop, restore: noop, translate: noop, rotate: noop, beginPath: noop, moveTo: noop, lineTo: noop, closePath: noop, fill: noop, stroke: noop, arc: noop, fillRect: noop };
    App.state.settings = { bpFacingArrows: true };
    App._drawFacingArrow(ctx, 0, 0, 0, 20);
    App._drawFacingArrow(ctx, 3, 0, 0, 20);
    App._drawStructCell(ctx, 'bed', 1, 0, 0, 20);     // directional -> draws arrow
    App._drawStructCell(ctx, 'gen_wall', 0, 0, 0, 20); // Structure -> no arrow
    App._drawStructCell(ctx, null, 0, 0, 0, 20);       // nothing
  } catch (e) { fail('[draw-helpers] threw ' + e.message); }

  // -- Export embeds <Name> and <Size>; import reads <Name> --
  total++;
  try {
    const xml = App.buildBlueprintXML({ '0,0': { struct: 'gen_wall' }, '2,3': { struct: 'door' } }, { name: 'My Base' });
    if (!xml.includes('<Name>My Base</Name>')) fail('[name] export missing <Name>');
    if (!/<Size>\(\d+, \d+\)<\/Size>/.test(xml)) fail('[name] export missing <Size>');
    // bounding box of (0,0)..(2,3) = 3x4
    if (!xml.includes('<Size>(3, 4)</Size>')) fail('[name] wrong bounding size: ' + (xml.match(/<Size>[^<]*<\/Size>/) || []));
    const r = App.parseBlueprintXML(xml);
    if (r.name !== 'My Base') fail('[name] import did not read <Name>: ' + r.name);
  } catch (e) { fail('[name] threw ' + e.message); }

  // -- Footprint placement: placing a 1x2 bed stamps both cells --
  total++;
  try {
    App.GRID_W = 60; App.GRID_H = 60;
    App.state.blueprints = {};
    App.state.activeLayer = 'struct'; App.state.activeTool = 'bed'; App.state.blueprintRot = 0;
    App._writeTile(0, 0, false);
    if (App.state.blueprints['0,0'].struct !== 'bed' || App.state.blueprints['0,1'].struct !== 'bed') fail('[footprint] bed did not fill 1x2');
    if (App.state.blueprints['0,2']) fail('[footprint] bed overfilled');
    // rotated bed -> 2x1
    App.state.blueprints = {}; App.state.blueprintRot = 1;
    App._writeTile(5, 5, false);
    if (App.state.blueprints['5,5'].struct !== 'bed' || App.state.blueprints['6,5'].struct !== 'bed') fail('[footprint] rotated bed not 2x1');
    // single-cell tool unaffected
    App.state.blueprints = {}; App.state.blueprintRot = 0; App.state.activeTool = 'door';
    App._writeTile(1, 1, false);
    if (App.state.blueprints['1,1'].struct !== 'door' || App.state.blueprints['1,2']) fail('[footprint] door should be 1x1');
  } catch (e) { fail('[footprint] threw ' + e.message); }

  // -- One facing arrow per object (anchor cell only) --
  total++;
  try {
    const noop = () => {};
    const ctx = { save: noop, restore: noop, translate: noop, rotate: noop, beginPath: noop, moveTo: noop, lineTo: noop, closePath: noop, fill: noop, stroke: noop, arc: noop, fillRect: noop };
    App.state.settings = { bpFacingArrows: true };
    // a single 1x2 bed: both tiles carry the SAME instance id (as import/stamp assign)
    App.state.blueprints = { '0,0': { struct: 'bed', inst: 'o1' }, '0,1': { struct: 'bed', inst: 'o1' } };
    let arrows = 0;
    const realArrow = App._drawFacingArrow;
    App._drawFacingArrow = () => { arrows++; };
    App._drawStructCell(ctx, 'bed', 0, 0, 0, 20, 0, 0);  // anchor (top-left of object) -> arrow
    App._drawStructCell(ctx, 'bed', 0, 0, 20, 20, 0, 1); // same-object tile above -> no arrow
    App._drawFacingArrow = realArrow;
    if (arrows !== 1) fail('[one-arrow] expected 1 arrow for a 1x2 bed, got ' + arrows);

    // Two identical beds side by side (DIFFERENT instance ids) must EACH get an arrow
    // - the regression the user hit: arrows vanished on adjacent same-type pieces.
    App.state.blueprints = { '0,0': { struct: 'bed', inst: 'oA' }, '1,0': { struct: 'bed', inst: 'oB' } };
    arrows = 0;
    App._drawFacingArrow = () => { arrows++; };
    App._drawStructCell(ctx, 'bed', 0, 0, 0, 20, 0, 0);   // object A -> arrow
    App._drawStructCell(ctx, 'bed', 0, 20, 0, 20, 1, 0);  // object B (different id) -> arrow too
    App._drawFacingArrow = realArrow;
    if (arrows !== 2) fail('[two-arrows] adjacent distinct beds should each show an arrow, got ' + arrows);
  } catch (e) { fail('[one-arrow] threw ' + e.message); }

  // -- Scanned mod sizes drive footprints (defName -> [w,h]) --
  total++;
  try {
    if (typeof ctx.setModDefSizes !== 'function') throw new Error('setModDefSizes not exposed');
    ctx.setModDefSizes({ DankPyon_BigBed: [2, 3] });
    if (JSON.stringify(ctx.vanillaDefSize('DankPyon_BigBed')) !== '[2,3]') fail('[modsize] not applied');
    // A modded multi-cell object now expands to its real footprint (2x3 = 6 cells)
    const r = App.parseBlueprintXML('<BuildableThings><li><ThingDef>DankPyon_BigBed</ThingDef><Position>(0,0,0)</Position></li></BuildableThings>');
    if (Object.keys(r.blueprints).length !== 6) fail('[modsize] modded footprint not 6 cells: ' + Object.keys(r.blueprints).length);
    if (r.stats.placed !== 1) fail('[modsize] should count as 1 object');
    // vanilla still works, and unknown falls back to 1x1
    if (JSON.stringify(ctx.vanillaDefSize('Table2x2c')) !== '[2,2]') fail('[modsize] vanilla broken');
    if (JSON.stringify(ctx.vanillaDefSize('Totally_Unknown')) !== '[1,1]') fail('[modsize] unknown not 1x1');
    ctx.setModDefSizes({}); // reset for other tests
  } catch (e) { fail('[modsize] threw ' + e.message); }

  // -- Delete objects keeps floors, drops empty cells --
  total++;
  try {
    App.recordBlueprintHistory = () => {}; App.renderAll = () => {}; App.triggerAutoSave = () => {}; App.toast = () => {};
    App.state.blueprints = { '0,0': { struct: 'bed', floor: 'gen_floor' }, '1,0': { struct: 'door' }, '2,2': { floor: 'floor_wood' } };
    App._doClearObjects();
    const bp = App.state.blueprints;
    if (!bp['0,0'] || bp['0,0'].struct !== null || bp['0,0'].floor !== 'gen_floor') fail('[clearObjects] floor not kept');
    if (bp['1,0']) fail('[clearObjects] empty cell not removed');
    if (!bp['2,2'] || bp['2,2'].floor !== 'floor_wood') fail('[clearObjects] floor-only cell wrongly removed');
  } catch (e) { fail('[clearObjects] threw ' + e.message); }

  // -- Delete Objects / Clear All keep swatches; Delete Imported removes them --
  total++;
  try {
    App.recordBlueprintHistory = () => {}; App.renderAll = () => {}; App.triggerAutoSave = () => {}; App.toast = () => {}; App._refreshCaches = () => {};
    App.state.customBuildings = {}; App.state.buildingOverrides = {};
    const objId = App._importedBuildingId('DankPyon_RawhideRack', 'DankPyon_RawWood', 'struct');
    const floorId = App._importedBuildingId('VFEArch_PlayerPackedDirt', null, 'floor');
    // Delete Objects keeps ALL swatches now
    App.state.blueprints = { '0,0': { struct: objId, floor: floorId }, '1,0': { struct: objId } };
    App._doClearObjects();
    if (!App.state.customBuildings[objId] || !App.state.customBuildings[floorId]) fail('[delete] Delete Objects should keep swatches');
    if (App.state.blueprints['1,0']) fail('[delete] Delete Objects left a struct-only cell');
    if (App.state.blueprints['0,0'].struct !== null || App.state.blueprints['0,0'].floor !== floorId) fail('[delete] Delete Objects should keep the floor');
    // Clear All keeps swatches too
    App.state.blueprints = { '0,0': { struct: objId, floor: floorId } };
    App._doClearBlueprints();
    if (Object.keys(App.state.blueprints).length !== 0) fail('[delete] Clear All left cells');
    if (!App.state.customBuildings[objId] || !App.state.customBuildings[floorId]) fail('[delete] Clear All wrongly removed swatches');
    // Delete Imported removes imported cells + swatches, keeps drawn items
    App.state.blueprints = { '0,0': { struct: objId, floor: floorId }, '2,2': { struct: 'gen_wall' } };
    App._doDeleteImported(new Set([objId, floorId]));
    if (App.state.customBuildings[objId] || App.state.customBuildings[floorId]) fail('[delete] Delete Imported left imported swatches');
    if (App.state.blueprints['0,0']) fail('[delete] Delete Imported left imported cell');
    if (!App.state.blueprints['2,2'] || App.state.blueprints['2,2'].struct !== 'gen_wall') fail('[delete] Delete Imported removed a drawn item');
  } catch (e) { fail('[delete] threw ' + e.message); }

  // -- Conduit 'line' shape connects only to same-def neighbours --
  total++;
  try {
    if (App._resolveShape('powerconduit') !== 'line') fail('[line] conduit default shape should be line');
    let rects = 0;
    const ctx = { fillStyle: '', fillRect: () => { rects++; }, save: () => {}, restore: () => {}, beginPath: () => {}, arc: () => {}, fill: () => {}, moveTo: () => {}, lineTo: () => {}, closePath: () => {}, rect: () => {}, translate: () => {}, rotate: () => {} };
    // conduit at (1,1); same conduit to up + left; a DIFFERENT def to right + down
    App.state.blueprints = {
      '1,1': { struct: 'powerconduit' }, '1,0': { struct: 'powerconduit' }, '0,1': { struct: 'powerconduit' },
      '2,1': { struct: 'door' }, '1,2': { struct: 'gen_wall' },
    };
    App._drawConnectedLine(ctx, 'powerconduit', '#c8a23a', 20, 20, 20, 1, 1);
    // 1 centre node + 2 arms (up, left) = 3 fillRects; the door/wall neighbours don't connect
    if (rects !== 3) fail('[line] expected node + 2 same-def arms (3 rects), got ' + rects);
    // isolated conduit (no gx/gy) -> just the node
    rects = 0;
    App._drawConnectedLine(ctx, 'powerconduit', '#c8a23a', 0, 0, 20);
    if (rects !== 1) fail('[line] preview should draw node only, got ' + rects);
  } catch (e) { fail('[line] threw ' + e.message); }

  // -- Wire underlay: conduits/pipes stack with objects and each other --
  total++;
  try {
    const ct = (xml, def) => (xml.match(new RegExp('<ThingDef>' + def + '</ThingDef>', 'g')) || []).length;
    if (ctx.isWireDef('PowerConduit') !== true) fail('[wire] conduit not detected');
    if (ctx.isWireDef('Mod_WaterPipe') !== true) fail('[wire] pipe not detected');
    if (ctx.isWireDef('Wall') !== false) fail('[wire] wall wrongly a wire');
    // A conduit, a pipe AND a wall on the SAME cell: wires stack, wall is the object
    const xml = '<BuildableThings>'
      + '<li><ThingDef>PowerConduit</ThingDef><Position>(0,0,0)</Position></li>'
      + '<li><ThingDef>Mod_WaterPipe</ThingDef><Position>(0,0,0)</Position></li>'
      + '<li><ThingDef>Wall</ThingDef><Position>(0,0,0)</Position></li>'
      + '</BuildableThings>';
    const r = App.parseBlueprintXML(xml);
    const cell = r.blueprints['0,0'];
    if (!cell || !Array.isArray(cell.wires) || cell.wires.length !== 2) fail('[wire] expected 2 stacked wires, got ' + (cell && cell.wires && cell.wires.length));
    if (cell.struct !== 'gen_wall') fail('[wire] wall should coexist as the object');
    const out = App.buildBlueprintXML(r.blueprints);
    if (ct(out, 'PowerConduit') !== 1 || ct(out, 'Mod_WaterPipe') !== 1 || ct(out, 'Wall') !== 1) fail('[wire] export missing one of conduit/pipe/wall');
    const r2 = App.parseBlueprintXML(out);
    if (r2.blueprints['0,0'].wires.length !== 2) fail('[wire] round-trip lost a wire');
  } catch (e) { fail('[wire] threw ' + e.message); }

  // -- Painting a wire stacks it on the underlay; erase clears everything --
  total++;
  try {
    App.GRID_W = 60; App.GRID_H = 60;
    App.state.blueprints = {};
    App.state.activeLayer = 'struct'; App.state.blueprintRot = 0;
    App.state.activeTool = 'gen_wall'; App._writeTile(3, 3, false);
    App.state.activeTool = 'powerconduit'; App._writeTile(3, 3, false); // wire (shape line)
    const c = App.state.blueprints['3,3'];
    if (c.struct !== 'gen_wall') fail('[wire-paint] object lost when adding wire');
    if (!Array.isArray(c.wires) || !c.wires.includes('powerconduit')) fail('[wire-paint] conduit not on wire layer');
    App._writeTile(3, 3, true);
    if (App.state.blueprints['3,3'].struct || (App.state.blueprints['3,3'].wires || []).length) fail('[wire-paint] erase did not clear');
  } catch (e) { fail('[wire-paint] threw ' + e.message); }

  // -- Default Pipe is a planning wire; custom wires export only with a real def --
  total++;
  try {
    if (App._resolveShape('pipe') !== 'line') fail('[pipe] default Pipe should be a line');
    if (App._isWireId('pipe') !== true) fail('[pipe] Pipe not recognised as wire');
    if (App._isWireId('powerconduit') !== true) fail('[pipe] Conduit not recognised as wire');
    // Planning wire (no def) must NOT emit an invalid ThingDef
    App.state.customBuildings = {};
    const out1 = App.buildBlueprintXML({ '0,0': { wires: ['pipe'] } });
    if (/<ThingDef>pipe<\/ThingDef>/.test(out1)) fail('[pipe] planning pipe should not export a def');
    // Custom wire WITH a def exports it
    App.state.customBuildings = { bld_x: { id: 'bld_x', label: 'My Pipe', layer: 'struct', shape: 'line', def: 'Mod_MyPipe' } };
    App.allBuildings = [...ctx.PRESET_BUILDINGS, ...Object.values(App.state.customBuildings)];
    const out2 = App.buildBlueprintXML({ '0,0': { wires: ['bld_x'] } });
    if (!out2.includes('<ThingDef>Mod_MyPipe</ThingDef>')) fail('[pipe] custom wire with def did not export');
    if (App._isWireId('bld_x') !== true) fail('[pipe] custom line not a wire');
    App.allBuildings = ctx.PRESET_BUILDINGS; // restore for later tests
  } catch (e) { fail('[pipe] threw ' + e.message); }

  // -- Cut & move: lift tiles to a clipboard, rotate, with wires + rot preserved --
  total++;
  try {
    App.recordBlueprintHistory = () => {}; App.renderBlueprintSidebar = () => {}; App._canvasFullDraw = () => {}; App.toast = () => {}; App.triggerAutoSave = () => {};
    App.GRID_W = 60; App.GRID_H = 60;
    App.state.blueprints = { '5,5': { struct: 'bed', floor: 'gen_floor', rot: 2 }, '6,5': { wires: ['powerconduit'] } };
    App._doCut(5, 5, 6, 5);
    if (App.state.blueprints['5,5'] || App.state.blueprints['6,5']) fail('[cut] source tiles not lifted off the grid');
    const clip = App._stampPlacing;
    if (!clip || !clip._clipboard || Object.keys(clip.cells).length !== 2) fail('[cut] clipboard not built');
    if (App.state.drawMode !== 'stamp_place') fail('[cut] did not enter place mode');
    if (clip.cells['0,0'].rot !== 2 || clip.cells['1,0'].wires[0] !== 'powerconduit') fail('[cut] rot/wires not preserved');
    // Rotate clockwise: 2x1 -> 1x2, struct rot increments
    App.rotateStamp(1);
    if (clip.w !== 1 || clip.h !== 2) fail('[cut] rotate did not swap dimensions');
    if (!clip.cells['0,0'] || !clip.cells['0,1']) fail('[cut] rotated cell positions wrong: ' + Object.keys(clip.cells).join());
    if (clip.cells['0,0'].rot !== 3) fail('[cut] struct facing not rotated (2 -> 3)');
  } catch (e) { fail('[cut] threw ' + e.message); }

  // -- Committed synthetic fixture blueprint (always runs deterministically in CI) --
  const fixtureBp = path.join(__dirname, 'fixtures', 'minimal-blueprint.xml');
  if (fs.existsSync(fixtureBp)) {
    total++;
    try {
      const xml = fs.readFileSync(fixtureBp, 'utf-8');
      const r = App.parseBlueprintXML(xml);
      if ((r.stats.placed + r.stats.terrain) === 0) fail('[fixture] parsed nothing from synthetic blueprint');
      if (r.name !== 'Fixture & Hall') fail('[fixture] did not unescape XML entity in blueprint name: ' + r.name);
      total++;
      const exported = App.buildBlueprintXML(r.blueprints, { name: r.name });
      const r2 = App.parseBlueprintXML(exported);
      if (r2.name !== 'Fixture & Hall') fail('[fixture-roundtrip] name entity lost on round-trip');
      if (r2.stats.placed !== r.stats.placed || r2.stats.terrain !== r.stats.terrain) {
        fail(`[fixture-roundtrip] counts changed: ${r.stats.placed}/${r.stats.terrain} -> ${r2.stats.placed}/${r2.stats.terrain}`);
      }
    } catch (e) { fail('[fixture] threw ' + e.message); }
  }

  // -- Real exported blueprint, opt-in via RIMJOBS_USE_LOCAL_SAVES=1 --
  if (process.env.RIMJOBS_USE_LOCAL_SAVES === '1') {
    try {
      const realDir = path.join(os.homedir(), 'AppData', 'LocalLow', 'Ludeon Studios', 'RimWorld by Ludeon Studios', 'Blueprints');
      if (fs.existsSync(realDir)) {
        const files = fs.readdirSync(realDir).filter(f => f.endsWith('.xml'));
        if (files.length) {
          total++;
          const xml = fs.readFileSync(path.join(realDir, files[0]), 'utf-8');
          const r = App.parseBlueprintXML(xml);
          console.log(`  real file: ${files[0]} -> placed=${r.stats.placed} terrain=${r.stats.terrain} unknown=${r.stats.unknown}`);
          if ((r.stats.placed + r.stats.terrain) === 0) fail('[real] parsed nothing from a real blueprint');
          for (const k in r.blueprints) if (!/^-?\d+,-?\d+$/.test(k)) fail(`[real] bad grid key ${k}`);
          total++;
          const r2 = App.parseBlueprintXML(App.buildBlueprintXML(r.blueprints));
          const r3 = App.parseBlueprintXML(App.buildBlueprintXML(r2.blueprints));
          if (r2.stats.placed > r.stats.placed || r2.stats.terrain > r.stats.terrain) {
            fail(`[real-roundtrip] invented items: ${r.stats.placed}/${r.stats.terrain} -> ${r2.stats.placed}/${r2.stats.terrain}`);
          }
          if (r3.stats.placed !== r2.stats.placed || r3.stats.terrain !== r2.stats.terrain) {
            fail(`[real-roundtrip] not idempotent: ${r2.stats.placed}/${r2.stats.terrain} -> ${r3.stats.placed}/${r3.stats.terrain}`);
          }
        }
      }
    } catch (e) { fail('[real] threw ' + e.message); }
  }

  return { name: 'blueprint xml interop', failures, total };
};
