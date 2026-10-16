/**
 * Trait editor + writer chain fuzz test.
 *
 * Exercises the per-pawn trait editor logic (App._traitConflicts / addPawnTrait /
 * removePawnTrait / _pawnCurrentTraits) against a random trait catalog with random
 * conflictingTraits + exclusionTags, then feeds the resulting ops through the actual
 * .rws writer (App._applyTraitEditsToBlock) and asserts:
 *
 *   1. _traitConflicts exactly mirrors RimWorld's rule (same def, conflictingTraits
 *      either way, or a shared exclusionTag).
 *   2. addPawnTrait never produces a conflicting set; removePawnTrait drops traits.
 *   3. The ops, applied to the pawn's <allTraits> block, yield XML whose trait set
 *      equals _pawnCurrentTraits (editor and writer agree), with no duplicates.
 *
 * Pure logic, no DOM/save needed, so it always runs.
 */
const { loadScripts } = require('./_harness');

function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

module.exports = function run() {
  const ctx = loadScripts(['data.js', 'app-pawns.js', 'app-save.js'], { App: {}, document: undefined, window: undefined });
  const A = ctx.App;
  A.toast = () => {}; A.triggerAutoSave = () => {}; A.renderPawnManager = () => {};
  A._renderPawnTraitEditor = () => {}; A._cleanModName = (x) => x;

  let failures = 0, total = 0;
  const fail = (m) => { failures++; if (failures <= 40) console.log('  FAIL', m); };
  const check = (c, m) => { total++; if (!c) fail(m); };

  const parseTraits = (xml) => {
    const body = (xml.match(/<allTraits>([\s\S]*?)<\/allTraits>/) || [])[1] || '';
    return (body.match(/<li\b[^>]*>[\s\S]*?<\/li>/g) || []).map(li => {
      const def = (li.match(/<def>([^<]+)<\/def>/) || [])[1];
      const dm = li.match(/<degree>(-?\d+)<\/degree>/);
      return { def, degree: dm ? parseInt(dm[1], 10) : 0 };
    });
  };
  const sameT = (a, b) => a.def === b.def && (a.degree | 0) === (b.degree | 0);

  for (let it = 0; it < 300; it++) {
    const rand = rng(0xa17c + it * 2246822519);
    const ri = (n) => Math.floor(rand() * n);

    // -- Random catalog: defs with 1-3 degrees, random conflicts + exclusion tags. --
    const nDefs = 4 + ri(8);
    const defs = [];
    for (let i = 0; i < nDefs; i++) defs.push('Trait' + i + (rand() < 0.3 ? '_Mod.X' : ''));
    const tags = ['TagA', 'TagB', 'TagC'];
    const catalog = [];
    const defMeta = {};
    for (const def of defs) {
      const conflictingTraits = defs.filter(d => d !== def && rand() < 0.12);
      const exclusionTags = tags.filter(() => rand() < 0.15);
      defMeta[def] = { conflictingTraits, exclusionTags };
      const degs = rand() < 0.5 ? [0] : (rand() < 0.5 ? [-1, 1] : [-2, -1, 1, 2]);
      for (const degree of degs) catalog.push({ def, degree, label: def + (degree ? '_' + degree : ''), desc: '', conflictingTraits, exclusionTags });
    }
    A.state = { pawns: [], traitCatalog: catalog };

    // -- Conflict rule parity. --
    const expectConflict = (a, b) => {
      if (a.def === b.def) return true;
      const ma = defMeta[a.def], mb = defMeta[b.def];
      if (ma.conflictingTraits.includes(b.def) || mb.conflictingTraits.includes(a.def)) return true;
      return ma.exclusionTags.some(t => mb.exclusionTags.includes(t));
    };
    for (let k = 0; k < 8; k++) {
      const a = catalog[ri(catalog.length)], b = catalog[ri(catalog.length)];
      check(A._traitConflicts({ def: a.def, degree: a.degree }, { def: b.def, degree: b.degree }) === expectConflict(a, b),
        `[it${it}] conflict mismatch ${a.def}/${a.degree} vs ${b.def}/${b.degree}`);
    }

    // -- Build a conflict-free base trait set (like a real pawn). --
    const base = [];
    for (const e of catalog) {
      if (rand() < 0.4 && !base.some(b => A._traitConflicts(e, b))) base.push({ def: e.def, degree: e.degree });
    }
    const lis = base.map(t => `<li><def>${t.def}</def><sourceGene>null</sourceGene>${t.degree ? `<degree>${t.degree}</degree>` : ''}</li>`).join('');
    const block = `<thing Class="Pawn"><def>Human</def><id>Hum${it}</id><traits><allTraits>${base.length ? lis : ''}</allTraits></traits></thing>`;

    const p = { id: 'p' + it, name: 'P', loadID: 'Hum' + it, _saveTraits: base.map(t => ({ def: t.def, degree: t.degree })) };
    A.state.pawns = [p];

    // -- Random edits. --
    const ops = 5 + ri(10);
    for (let o = 0; o < ops; o++) {
      if (rand() < 0.5) {
        const e = catalog[ri(catalog.length)];
        A.addPawnTrait(p.id, e.def, e.degree); // guarded; may no-op on conflict
      } else {
        const cur = A._pawnCurrentTraits(p);
        if (cur.length) { const t = cur[ri(cur.length)]; A.removePawnTrait(p.id, t.def, t.degree); }
      }
    }

    const expected = A._pawnCurrentTraits(p);

    // -- Invariant: the computed current set is conflict-free. --
    for (let i = 0; i < expected.length; i++)
      for (let j = i + 1; j < expected.length; j++)
        check(!A._traitConflicts(expected[i], expected[j]), `[it${it}] current set has a conflict ${expected[i].def} vs ${expected[j].def}`);

    // -- Writer agrees with the editor. --
    const out = A._applyTraitEditsToBlock(block, p._traitOps);
    const written = parseTraits(out);
    check(written.length === expected.length, `[it${it}] written count ${written.length} != expected ${expected.length}`);
    for (const e of expected) check(written.some(w => sameT(w, e)), `[it${it}] expected ${e.def}/${e.degree} missing from written`);
    for (const w of written) check(expected.some(e => sameT(e, w)), `[it${it}] extra ${w.def}/${w.degree} in written`);
    // No duplicates.
    const seen = new Set();
    for (const w of written) { const k = w.def + '|' + w.degree; check(!seen.has(k), `[it${it}] duplicate ${k}`); seen.add(k); }
    // Structure intact.
    check((out.match(/<thing\b/g) || []).length === 1, `[it${it}] thing balance changed`);
  }

  return { name: 'trait editor fuzz', failures, total };
};
