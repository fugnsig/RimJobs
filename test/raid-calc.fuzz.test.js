/**
 * Raid-points calculator fuzz test.
 * Drives the numeric raid maths (_lerpTable, _daysToQuadrum, _quadrumToDays,
 * calculateRaidPoints) against corrupt/legacy state.raid (strings, NaN, missing,
 * negatives, huge) and asserts every result is a finite number in range, never
 * NaN/Infinity. state.raid is not coerced by the normaliser, so this is real.
 */
const { loadScripts } = require('./_harness');

module.exports = function run() {
  let failures = 0, total = 0;
  const fail = (m) => { failures++; console.log('  FAIL', m); };

  const ctx = loadScripts(['app-raid.js'], {
    App: { state: { raid: {} }, _QUADRUMS: ['Aprimay', 'Jugust', 'Septober', 'Decembary'] },
    document: { getElementById: () => null },
    window: {},
  });
  const App = ctx.App;

  // -- _lerpTable --
  const T = [[0, 0], [10, 0.5], [40, 1]];
  const checkLerp = (label, v, table = T) => {
    total++;
    let out;
    try { out = App._lerpTable(v, table); }
    catch (e) { return fail(`[lerp:${label}] threw ${e.message}`); }
    if (!Number.isFinite(out)) fail(`[lerp:${label}] => ${out}`);
  };
  checkLerp('below', -5); checkLerp('above', 999); checkLerp('mid', 5);
  checkLerp('boundary', 10); checkLerp('NaN', NaN); checkLerp('undefined', undefined);
  checkLerp('string-num', '5'); checkLerp('string-junk', 'abc');
  checkLerp('single', 7, [[3, 9]]);

  // -- _daysToQuadrum / _quadrumToDays --
  const checkDate = (label, d) => {
    total++;
    let out;
    try { out = App._daysToQuadrum(d); }
    catch (e) { return fail(`[date:${label}] threw ${e.message}`); }
    if (!out || !Number.isFinite(out.year) || !Number.isFinite(out.quadrumIdx) || !Number.isFinite(out.day))
      fail(`[date:${label}] bad ${JSON.stringify(out)}`);
  };
  [1, 0, 60, 61, -10, 1e9, NaN, undefined, 3.7].forEach((d, i) => checkDate('d' + i, d));
  total++;
  try { const x = App._quadrumToDays(2, 5, 5502); if (!Number.isFinite(x)) fail(`[q2d] => ${x}`); }
  catch (e) { fail(`[q2d] threw ${e.message}`); }

  // -- calculateRaidPoints --
  const checkRaid = (label, raid) => {
    total++;
    App.state.raid = raid;
    let r;
    try { r = App.calculateRaidPoints(); }
    catch (e) { return fail(`[raid:${label}] threw ${e.message}`); }
    if (!r) return fail(`[raid:${label}] no result`);
    for (const k of ['raidPoints', 'wealthPoints', 'pawnPoints', 'threatScale', 'startingFactor', 'adaptFactor', 'storytellerWealth']) {
      if (!Number.isFinite(r[k])) fail(`[raid:${label}] ${k}=${r[k]}`);
    }
    if (Number.isFinite(r.raidPoints) && (r.raidPoints < 35 || r.raidPoints > 10000)) fail(`[raid:${label}] raidPoints out of range ${r.raidPoints}`);
  };
  checkRaid('empty', {});
  checkRaid('valid', { useWealthTotal: true, wealthTotal: 350000, colonists: 6, difficulty: 'strive', daysPassed: 30, adaptDays: 10 });
  checkRaid('split-wealth', { wealthItems: 50000, wealthCreatures: 2000, wealthBuildings: 80000, colonists: 4, slaves: 1, children: 2, animals: 5, mechs: 0 });
  checkRaid('string-fields', { wealthTotal: 'abc', useWealthTotal: true, colonists: 'lots', slaves: 'x', daysPassed: 'soon', adaptDays: 'meh', difficulty: 'strive' });
  checkRaid('nan-fields', { wealthTotal: NaN, useWealthTotal: true, colonists: NaN, animals: NaN, mechs: NaN, daysPassed: NaN, adaptDays: NaN });
  checkRaid('negatives', { wealthItems: -1000, colonists: -5, daysPassed: -100, adaptDays: -999, difficulty: 'losing' });
  checkRaid('huge', { wealthTotal: 1e12, useWealthTotal: true, colonists: 1e6, daysPassed: 1e6, adaptDays: 1e6 });
  checkRaid('unknown-difficulty', { difficulty: 'apocalypse', wealthTotal: 100000, useWealthTotal: true, colonists: 3 });
  checkRaid('null-raid-fields', { wealthTotal: null, colonists: null, difficulty: null });

  return { name: 'raid calc fuzz', failures, total };
};
