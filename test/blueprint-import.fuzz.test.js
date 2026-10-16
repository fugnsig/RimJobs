/**
 * Blueprint layout-import fuzz test.
 * Drives App._sanitizeBlueprintMap (the validator behind importLayoutFromJSON,
 * an untrusted paste surface) and asserts it always returns a plain object map
 * of "x,y" -> cell-object, dropping anything malformed, and never throws.
 */
const { loadScripts } = require('./_harness');

module.exports = function run() {
  let failures = 0, total = 0;
  const fail = (m) => { failures++; console.log('  FAIL', m); };

  const ctx = loadScripts(['app-blueprint.js'], {
    App: { state: {} },
    document: { getElementById: () => null },
    window: {},
  });
  const sanitize = (v) => ctx.App._sanitizeBlueprintMap(v);

  const expectMap = (label, input, expectKeys) => {
    total++;
    let out;
    try { out = sanitize(input); }
    catch (e) { return fail(`[${label}] threw: ${e.message}`); }
    if (!out || typeof out !== 'object' || Array.isArray(out)) return fail(`[${label}] not a plain object`);
    for (const k in out) {
      if (!/^\d+,\d+$/.test(k)) fail(`[${label}] kept bad key ${k}`);
      const c = out[k];
      if (!c || typeof c !== 'object' || Array.isArray(c)) fail(`[${label}] kept bad cell at ${k}`);
    }
    if (expectKeys != null) {
      const n = Object.keys(out).length;
      if (n !== expectKeys) fail(`[${label}] kept ${n} keys, expected ${expectKeys}`);
    }
    return out;
  };

  // non-objects / scalars -> empty map
  [null, undefined, 42, 3.14, 'a string', true, NaN, [], [1, 2, 3]].forEach((v, i) => expectMap('scalar#' + i, v, 0));

  // valid map passes through
  expectMap('valid', { '0,0': { floor: 'Concrete', struct: null }, '1,2': { struct: 'Wall' }, '-3,-4': { floor: 'X' } }, 2);

  // mixed: only well-formed "x,y" -> object cells survive
  expectMap('mixed', {
    '0,0': { floor: 'A' },          // keep
    'notacoord': { floor: 'B' },    // drop (bad key)
    '5,5': null,                    // drop (null cell)
    '6,6': 'wall',                  // drop (scalar cell)
    '7,7': [1, 2],                  // drop (array cell)
    '8,8': { struct: 'OK' },        // keep
    '1.5,2': { floor: 'frac' },     // drop (non-integer key)
  }, 2);

  // prototype-pollution-ish keys are not coordinates, so dropped
  expectMap('weird-keys', { '__proto__': { polluted: true }, 'constructor': {}, '9,9': { floor: 'Z' } }, 1);

  // large
  const big = {}; for (let i = 0; i < 500; i++) big[i + ',' + i] = { floor: 'F' + i };
  expectMap('large', big, 500);

  expectMap('bounded', { '511,511': { struct: 'Wall' }, '512,0': { struct: 'Wall' }, '0,999999': { floor: 'X' } }, 1);
  expectMap('field-types', { '1,1': { floor: { poison: true } }, '2,2': { struct: 'Wall', wires: 'PowerConduit' } }, 0);

  total++;
  try {
    ctx.App._sanitizeBlueprintMap({ '0,0': { floor: { poison: true } } }, { strict: true });
    fail('[strict] accepted a non-string object id');
  } catch (_) {}

  return { name: 'blueprint import fuzz', failures, total };
};
