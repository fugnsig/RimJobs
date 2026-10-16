/**
 * Charts + effectiveSkill robustness test.
 * Exercises the REAL App.effectiveSkill (skill maths feeding the radar, skills
 * web, optimiser) and Charts.renderColonyRadar against corrupt pawns, a missing
 * precepts map, and bad sizes. Asserts: effectiveSkill is always a finite 0-20,
 * and the radar SVG is a string with no NaN/undefined coordinates - never throws.
 */
const { loadScripts } = require('./_harness');

module.exports = function run() {
  let failures = 0, total = 0;
  const fail = (m) => { failures++; console.log('  FAIL', m); };

  const ctx = loadScripts(['data.js', 'app-pawns.js', 'charts.js'], {
    App: {
      state: { precepts: {}, customGenes: {}, customBackstories: {} },
      getXeno: () => ({ skillMods: {}, genes: [] }),
      getTrait: () => null,
      getRole: () => ({}),
      getIdeoEffects: () => ({}),
    },
    document: { getElementById: () => null },
    window: {},
  });
  const App = ctx.App;
  const Charts = ctx.Charts;

  // -- effectiveSkill: finite 0-20 for any pawn / state --
  const checkSkill = (label, pawn, skillId = 'shoot') => {
    total++;
    let v;
    try { v = App.effectiveSkill(pawn, skillId); }
    catch (e) { return fail(`[skill:${label}] threw ${e.message}`); }
    if (!Number.isFinite(v) || v < 0 || v > 20) fail(`[skill:${label}] => ${v}`);
  };
  checkSkill('normal', { skills: { shoot: 12 }, xenotype: 'baseliner' });
  checkSkill('no-skills-map', { xenotype: 'baseliner' });
  checkSkill('skills-null', { skills: null });
  checkSkill('skill-string', { skills: { shoot: 'abc' } });
  checkSkill('skill-nan', { skills: { shoot: NaN } });
  checkSkill('skill-huge', { skills: { shoot: 9999 } });
  checkSkill('skill-negative', { skills: { shoot: -50 } });
  checkSkill('empty-pawn', {});
  checkSkill('null-pawn', null);
  // missing precepts map must not crash combat-skill path
  total++;
  try {
    const saved = App.state.precepts;
    App.state.precepts = undefined;
    const v = App.effectiveSkill({ skills: { melee: 5 } }, 'melee');
    App.state.precepts = saved;
    if (!Number.isFinite(v)) fail(`[skill:no-precepts] => ${v}`);
  } catch (e) { fail(`[skill:no-precepts] threw ${e.message}`); }

  // -- renderColonyRadar: clean SVG string, no NaN/undefined coords --
  const checkRadar = (label, pawns, size) => {
    total++;
    let svg;
    try { svg = Charts.renderColonyRadar(pawns, size); }
    catch (e) { return fail(`[radar:${label}] threw ${e.message}`); }
    if (typeof svg !== 'string') return fail(`[radar:${label}] returned ${typeof svg}`);
    if (/NaN/.test(svg)) fail(`[radar:${label}] contains NaN`);
    if (/(x|y|points)="[^"]*undefined/.test(svg)) fail(`[radar:${label}] contains undefined coord`);
  };
  checkRadar('empty', []);
  checkRadar('normal', [{ skills: { shoot: 10, melee: 5 }, xenotype: 'baseliner' }, { skills: { shoot: 3 } }]);
  checkRadar('corrupt-pawns', [{}, { skills: null }, { skills: { shoot: 'x' } }, null].filter(p => p !== undefined));
  checkRadar('not-array', 'nope');
  checkRadar('size-nan', [{ skills: { shoot: 5 } }], NaN);
  checkRadar('size-zero', [{ skills: { shoot: 5 } }], 0);
  checkRadar('size-negative', [{ skills: { shoot: 5 } }], -100);
  checkRadar('size-huge', [{ skills: { shoot: 5 } }], 1e9);

  return { name: 'charts + effectiveSkill fuzz', failures, total };
};
