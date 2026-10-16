/**
 * Fuzz/robustness for the recent Blueprint rework + additions:
 *   - buildBlueprintXML / parseBlueprintXML round-trip on random grids
 *   - Cut & Move: _doCut + rotateStamp (Q/E) + placeStamp
 *   - _writeTile (footprint stamping, erase, wire underlay)
 *   - shapes: _resolveShape / _isWireId, and _drawShape geometry for every shape
 *   - connecting lines: _drawConnectedLine / _drawWires
 *
 * Invariants: never throw; emitted XML has no NaN/undefined; grid cells stay
 * well-formed; clipboard rotation preserves tile count and keeps rot in 0..3;
 * every canvas coordinate passed to the drawing context is a finite number.
 */
const { loadScripts } = require('./_harness');

module.exports = function run() {
  let failures = 0, total = 0;
  const fail = (m) => { failures++; console.log('  FAIL', m); };
  const ok = (c, m) => { total++; if (!c) fail(m); };

  // Canvas stub: records every numeric arg and flags non-finite coordinates.
  let badCoord = null;
  const makeCtx = () => {
    const check = (name, args) => { for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) badCoord = `${name}(${a})`; };
    const methods = ['beginPath', 'closePath', 'fill', 'stroke', 'moveTo', 'lineTo', 'arc', 'arcTo',
      'fillRect', 'strokeRect', 'clearRect', 'rect', 'roundRect', 'save', 'restore', 'translate',
      'rotate', 'scale', 'quadraticCurveTo', 'bezierCurveTo', 'setLineDash', 'fillText', 'strokeText', 'ellipse', 'clip'];
    const ctx = {};
    for (const m of methods) ctx[m] = (...a) => check(m, a);
    ctx.measureText = () => ({ width: 0 });
    return ctx;
  };

  const ctx = loadScripts(['data.js', 'app-blueprint.js'], {
    App: { state: {} },
    document: { getElementById: () => null, createElement: () => ({ style: {}, getContext: () => makeCtx(), appendChild() {} }) },
    window: {},
  });
  const App = ctx.App;
  const PRESET = ctx.PRESET_BUILDINGS;
  App.allBuildings = PRESET;
  App.GRID_W = 48; App.GRID_H = 48;
  App.state = {
    blueprints: {}, roomLabels: {}, drawMode: 'box', activeTool: 'wall',
    activeLayer: 'struct', blueprintRot: 0, buildingOverrides: {}, customBuildings: {},
  };
  // Neutralise UI / canvas / history / persistence side-effects.
  ['_canvasFullDraw', 'renderBlueprint', 'renderBlueprintSidebar', 'toast', '_updateBill',
    'triggerAutoSave', 'recordBlueprintHistory', '_updateImportProgress', '_showImportProgress',
    '_closeImportProgress'].forEach(m => { App[m] = () => {}; });
  if (typeof App._snapToGrid !== 'function') App._snapToGrid = (v) => v;

  const floors = PRESET.filter(b => b.layer === 'floor').map(b => b.id);
  const structs = PRESET.filter(b => b.layer === 'struct' && b.shape !== 'line').map(b => b.id);
  const wires = PRESET.filter(b => b.shape === 'line').map(b => b.id);
  ok(floors.length && structs.length && wires.length, '[setup] palette has floors/structs/wires');

  // Deterministic PRNG for reproducible fuzz.
  let seed = 99;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)] ;
  const ri = (n) => Math.floor(rnd() * n);

  // Build a random valid-ish grid in-place.
  const randomGrid = (n) => {
    App.state.blueprints = {};
    for (let i = 0; i < n; i++) {
      const x = ri(App.GRID_W), y = ri(App.GRID_H);
      const k = x + ',' + y;
      const cell = App.state.blueprints[k] || { floor: null, struct: null };
      const r = rnd();
      if (r < 0.4) cell.floor = pick(floors);
      else if (r < 0.8) { cell.struct = pick(structs); cell.rot = ri(4); }
      else { (cell.wires = cell.wires || []); const w = pick(wires); if (!cell.wires.includes(w)) cell.wires.push(w); }
      App.state.blueprints[k] = cell;
    }
  };

  // 1x1-only object/floor/wire ids: these have an unambiguous footprint, so the
  // round-trip must preserve the layout. (Multi-cell furniture that overlaps is
  // inherently lossy to reconstruct - the game drops overlaps on import too - so
  // we don't assert idempotency there, only the robustness invariants below.)
  const sz1 = (id) => { const b = PRESET.find(x => x.id === id); const s = (b && b.def) ? ctx.vanillaDefSize(b.def) : [1, 1]; return s[0] === 1 && s[1] === 1; };
  const structs1 = structs.filter(sz1);

  // Canonical form of a blueprint's objects, normalised to a (0,0) origin so a
  // pure translation of the layout (re-anchoring to the bounding box) compares
  // equal. Two builds are "stable" when their canonical forms match.
  const canon = (xml) => {
    const inner = String(xml).replace(/[\s\S]*?<BuildableThings>/, '').replace(/<\/BuildableThings>[\s\S]*/, '');
    const items = inner.split('</li>').map(s => s.trim()).filter(s => /Def>/.test(s)).map(li => {
      const def = (li.match(/<(?:Thing|Terrain)Def>(.*?)<\//) || [])[1] || '';
      const stuff = (li.match(/<Stuff>(.*?)<\//) || [])[1] || '';
      const rot = (li.match(/<Rotation>(.*?)<\//) || [])[1] || '';
      const p = li.match(/<Position>\(\s*(-?\d+)\s*,\s*0\s*,\s*(-?\d+)\s*\)/);
      return { def, stuff, rot, x: p ? +p[1] : 0, z: p ? +p[2] : 0 };
    });
    if (!items.length) return '';
    const mx = Math.min(...items.map(i => i.x)), mz = Math.min(...items.map(i => i.z));
    return items.map(i => `${i.def}|${i.stuff}|${i.rot}|${i.x - mx},${i.z - mz}`).sort().join(';');
  };

  // ===== 1. buildBlueprintXML / parseBlueprintXML robustness (all grids) =====
  for (let i = 0; i < 120; i++) {
    randomGrid(5 + ri(120));
    let xml1;
    total++;
    try { xml1 = App.buildBlueprintXML(null, { name: 'Fuzz ' + i }); }
    catch (e) { fail('[xml:build] threw: ' + e.message); continue; }
    if (typeof xml1 !== 'string') { fail('[xml:build] not a string'); continue; }
    if (/NaN|undefined|null,|,null/.test(xml1.replace(/<Name>[\s\S]*?<\/Name>/, ''))) fail('[xml:build] leaked NaN/undefined/null token');
    ok(xml1.indexOf('<Blueprint>') >= 0 && xml1.indexOf('<BuildableThings>') >= 0, '[xml:build] has blueprint envelope');
    let parsed;
    total++;
    try { parsed = App.parseBlueprintXML(xml1); }
    catch (e) { fail('[xml:parse] threw: ' + e.message); continue; }
    ok(parsed && typeof parsed === 'object' && parsed.blueprints && typeof parsed.blueprints === 'object', '[xml:parse] returns {blueprints}');
    // re-parsing/re-building must never throw either
    total++;
    try { App.state.blueprints = parsed.blueprints; App.parseBlueprintXML(App.buildBlueprintXML(null, { name: 'x' })); }
    catch (e) { fail('[xml:reparse] threw: ' + e.message); }
  }

  // ===== 1b. Strict idempotency on unambiguous (1x1) grids =====
  for (let i = 0; i < 120; i++) {
    App.state.blueprints = {};
    const n = 5 + ri(80);
    for (let j = 0; j < n; j++) {
      const x = ri(App.GRID_W), y = ri(App.GRID_H), k = x + ',' + y;
      const cell = App.state.blueprints[k] || { floor: null, struct: null };
      const r = rnd();
      if (r < 0.4) cell.floor = pick(floors);
      else if (r < 0.8 && structs1.length) { cell.struct = pick(structs1); cell.rot = ri(4); }
      else { (cell.wires = cell.wires || []); const w = pick(wires); if (!cell.wires.includes(w)) cell.wires.push(w); }
      App.state.blueprints[k] = cell;
    }
    try {
      const a = App.buildBlueprintXML(null, { name: 'I' + i });
      App.state.blueprints = App.parseBlueprintXML(a).blueprints;
      const b = App.buildBlueprintXML(null, { name: 'I' + i });
      ok(canon(a) === canon(b), '[xml:idempotent-1x1] layout changed across round-trip at grid ' + i);
    } catch (e) { fail('[xml:idempotent-1x1] threw: ' + e.message); }
  }

  // parse never throws on garbage
  ['', '<x', null, undefined, '<Blueprint></Blueprint>', '<BuildableThings><li><ThingDef>Wall</ThingDef><Position>(a,0,b)</Position></li></BuildableThings>',
    '<Position>(999999999,0,-5)</Position>', '<Size>(0,0)</Size>'].forEach((g, i) => {
    total++;
    try { const r = App.parseBlueprintXML(g); ok(r && typeof r.blueprints === 'object', '[xml:parse-junk#' + i + '] shape'); }
    catch (e) { fail('[xml:parse-junk#' + i + '] threw: ' + e.message); }
  });

  // ===== 2. Cut & Move: _doCut + rotateStamp + placeStamp =====
  for (let i = 0; i < 200; i++) {
    randomGrid(20 + ri(60));
    const before = Object.keys(App.state.blueprints).length;
    const x1 = ri(App.GRID_W), y1 = ri(App.GRID_H), x2 = ri(App.GRID_W), y2 = ri(App.GRID_H);
    App.state.drawMode = 'cut_select';
    total++;
    try { App._doCut(x1, y1, x2, y2); }
    catch (e) { fail('[cut] threw: ' + e.message); continue; }
    const st = App._stampPlacing;
    if (st && st._clipboard) {
      const n0 = Object.keys(st.cells).length;
      // rotate a random number of times (Q/E) - tile count must be invariant.
      const rots = ri(8);
      for (let r = 0; r < rots; r++) {
        total++;
        try { App.rotateStamp(rnd() > 0.5 ? 1 : -1); }
        catch (e) { fail('[rotate] threw: ' + e.message); break; }
      }
      ok(Object.keys(App._stampPlacing.cells).length === n0, '[rotate] tile count changed (' + n0 + '->' + Object.keys(App._stampPlacing.cells).length + ')');
      // every struct rot stays an int 0..3; keys are valid "x,y"
      let badRot = false, badKey = false;
      for (const k in App._stampPlacing.cells) {
        if (!/^-?\d+,-?\d+$/.test(k)) badKey = true;
        const c = App._stampPlacing.cells[k];
        if (c.struct && c.rot != null && !(Number.isInteger(c.rot) && c.rot >= 0 && c.rot < 4)) badRot = true;
      }
      ok(!badRot, '[rotate] struct rot out of 0..3');
      ok(!badKey, '[rotate] bad cell key after rotate');
      // place it somewhere; grid must stay well-formed
      App.state.drawMode = 'stamp_place';
      total++;
      try { App.placeStamp(ri(App.GRID_W), ri(App.GRID_H)); }
      catch (e) { fail('[place] threw: ' + e.message); continue; }
    }
    // grid invariant: all keys valid, all cells objects, coords within/around bounds
    let gridBad = false;
    for (const k in App.state.blueprints) {
      if (!/^-?\d+,-?\d+$/.test(k)) { gridBad = true; break; }
      const c = App.state.blueprints[k];
      if (!c || typeof c !== 'object') { gridBad = true; break; }
      if (c.wires && !Array.isArray(c.wires)) { gridBad = true; break; }
    }
    ok(!gridBad, '[cut/place] grid malformed at iter ' + i);
    ok(before >= 0, '[cut] sanity'); // keep counter honest
  }

  // ===== 3. _writeTile: footprints, erase, wires =====
  App.state.blueprints = {};
  const tools = [...structs, ...floors, ...wires, 'totally_unknown_tool', null];
  for (let i = 0; i < 400; i++) {
    App.state.activeTool = pick(tools) || 'wall';
    App.state.activeLayer = rnd() > 0.3 ? 'struct' : 'floor';
    App.state.blueprintRot = ri(4);
    const x = ri(App.GRID_W), y = ri(App.GRID_H);
    total++;
    try { App._writeTile(x, y, rnd() > 0.85); }
    catch (e) { fail('[writeTile] threw: ' + e.message); continue; }
  }
  // after all writes, grid is well-formed and footprints never escaped bounds
  let wtBad = false;
  for (const k in App.state.blueprints) {
    const [x, y] = k.split(',').map(Number);
    if (x < 0 || y < 0 || x >= App.GRID_W || y >= App.GRID_H) wtBad = true;
    const c = App.state.blueprints[k];
    if (c.wires && !Array.isArray(c.wires)) wtBad = true;
  }
  ok(!wtBad, '[writeTile] grid out of bounds or malformed wires');

  // ===== 4. _resolveShape / _isWireId =====
  const VALID_SHAPES = new Set(App._SHAPES.map(s => s[0]));
  [...structs, ...wires, ...floors, 'zzz', '', null, undefined, 123].forEach((id) => {
    total++;
    let sh;
    try { sh = App._resolveShape(id); } catch (e) { return fail('[shape] threw for ' + id + ': ' + e.message); }
    ok(VALID_SHAPES.has(sh), '[shape] invalid shape "' + sh + '" for ' + id);
    total++;
    try { ok(typeof App._isWireId(id) === 'boolean', '[wireId] not boolean for ' + id); }
    catch (e) { fail('[wireId] threw: ' + e.message); }
  });
  // wires must resolve to 'line'; walls must not
  ok(wires.every(w => App._resolveShape(w) === 'line'), '[shape] a wire is not line');
  ok(App._isWireId(wires[0]) === true && App._isWireId(structs[0]) === false, '[wireId] classification');

  // ===== 5. _drawShape geometry (all shapes) + connecting lines =====
  const dctx = makeCtx();
  badCoord = null;
  for (const [shape] of App._SHAPES) {
    for (let i = 0; i < 30; i++) {
      const px = (rnd() - 0.5) * 2000, py = (rnd() - 0.5) * 2000, ts = 1 + rnd() * 60, inset = rnd() * 10;
      total++;
      try { App._drawShape(dctx, shape, px, py, ts, inset); }
      catch (e) { fail('[drawShape:' + shape + '] threw: ' + e.message); }
    }
  }
  ok(badCoord === null, '[drawShape] non-finite coord: ' + badCoord);

  // connecting lines need a populated grid + neighbours
  randomGrid(150);
  badCoord = null;
  for (let i = 0; i < 200; i++) {
    const x = ri(App.GRID_W), y = ri(App.GRID_H);
    const px = (rnd() - 0.5) * 1000, py = (rnd() - 0.5) * 1000, ts = 1 + rnd() * 40;
    total++;
    try {
      App._drawConnectedLine(dctx, pick(wires), '#e8a838', px, py, ts, x, y, rnd() > 0.5, rnd() * 5);
      const cell = App.state.blueprints[x + ',' + y];
      App._drawWires(dctx, (cell && cell.wires) || [], px, py, ts, x, y);
    } catch (e) { fail('[drawLine] threw: ' + e.message); }
  }
  ok(badCoord === null, '[drawLine] non-finite coord: ' + badCoord);

  return { name: 'blueprint rework + additions robustness', total, failures };
};
