const { loadScripts } = require('./_harness');

module.exports = function run() {
  let total = 0, failures = 0, nextFrame = 1, draws = 0;
  const frames = new Map();
  const check = (label, actual, expected = true) => {
    total++;
    if (!Object.is(actual, expected)) {
      failures++;
      console.log(`  FAIL ${label}: expected ${expected}, got ${actual}`);
    }
  };
  const ctx = loadScripts(['data.js', 'app-relations.js'], {
    App: { state: { pawns: [] } },
    document: { getElementById: () => null },
    window: { devicePixelRatio: 1 },
    requestAnimationFrame: callback => { const id = nextFrame++; frames.set(id, callback); return id; },
    cancelAnimationFrame: id => frames.delete(id),
  });
  const app = ctx.App;
  const pawn = (id, extra = {}) => ({ id, name: id, loadID: id + 'L', bioAge: 25,
    gender: 'Male', traits: [], relations: [], ...extra });
  const a = pawn('AdultA'), b = pawn('AdultB', { gender: 'Female' });
  app.state.pawns = [a, b];

  // Candidate eligibility must not depend on graph visibility filters or pair order.
  check('living adult pair', app._estimateRomanceChance(a, b), 1);
  for (const [label, extra] of [
    ['child', { bioAge: 8 }], ['under age', { bioAge: 15.99 }],
    ['deceased', { dead: true }], ['unknown age', { bioAge: undefined }],
    ['null age', { bioAge: null }], ['invalid age', { bioAge: NaN }],
  ]) {
    const candidate = pawn(label, extra);
    check(label + ' as first pawn', app._estimateRomanceChance(candidate, b), 0);
    check(label + ' as second pawn', app._estimateRomanceChance(b, candidate), 0);
  }
  check('same pawn excluded', app._estimateRomanceChance(a, a), 0);
  check('same ID excluded', app._estimateRomanceChance(a, { ...b, id: a.id }), 0);
  check('age 16 starts at zero', app._estimateRomanceChance({ ...a, bioAge: 16 }, b), 0);
  check('unknown gender respects age ramp', app._estimateRomanceChance({ ...a, bioAge: 16, gender: null }, b), 0);
  check('age 17 half weight', app._estimateRomanceChance({ ...a, bioAge: 17 }, b), 0.5);
  check('both age factors applied', app._estimateRomanceChance({ ...a, bioAge: 17 }, { ...b, bioAge: 17 }), 0.25);
  check('age 18 full weight', app._estimateRomanceChance({ ...a, bioAge: 18 }, b), 1);
  const candidates = [a, b, pawn('ChildCandidate', { bioAge: 8 }),
    pawn('DeadCandidate', { dead: true }), pawn('UnknownCandidate', { bioAge: null })];
  const romanceHtml = app._relBuildRomanceSection(candidates);
  check('adult names rendered', romanceHtml.includes('AdultA + AdultB'));
  for (const name of ['ChildCandidate', 'DeadCandidate', 'UnknownCandidate']) {
    check(name + ' absent from suggestions', !romanceHtml.includes(name));
  }
  check('empty eligible list renders empty state', app._relBuildRomanceSection(candidates.slice(2)).includes('No compatible pairs'));

  // Imported app IDs and raw save records must have the same social effects.
  for (const [id, def, degree, expected] of [
    ['beautiful', 'Beauty', 2, 40], ['pretty', 'Beauty', 1, 20],
    ['ugly', 'Beauty', -1, -20], ['staggeringly_ugly', 'Beauty', -2, -40],
    ['annoying_voice', 'AnnoyingVoice', 0, -25], ['creepy_breathing', 'CreepyBreathing', 0, -20],
  ]) {
    check(id + ' opinion', app._estimateOpinion(a, { ...b, traits: [id] }), expected);
    check(def + '/' + degree + ' raw opinion', app._estimateOpinion(a, { ...b, traits: [{ def, degree }] }), expected);
    check(id + ' object ID opinion', app._estimateOpinion(a, { ...b, traits: [{ id }] }), expected);
  }
  check('Kind removes ugly penalty', app._estimateOpinion({ ...a, traits: ['kind'] }, { ...b, traits: ['ugly'] }), 0);
  check('raw Kind removes ugly penalty', app._estimateOpinion({ ...a, traits: [{ def: 'Kind' }] }, { ...b, traits: ['ugly'] }), 0);
  check('Kind retains voice penalty', app._estimateOpinion({ ...a, traits: ['kind'] }, { ...b, traits: ['annoying_voice'] }), -25);
  check('neutral Beauty is neutral', app._estimateOpinion(a, { ...b, traits: [{ def: 'Beauty', degree: 0 }] }), 0);
  check('AG Beauty import alias', app._estimateOpinion(a, { ...b, traits: [{ def: 'AG_Beauty', degree: 2 }] }), 40);
  check('cleared traits ignore stale save snapshot', app._estimateOpinion(a, { ...b, traits: [], _saveTraits: [{ def: 'Beauty', degree: 2 }] }), 0);
  check('malformed trait list is safe', app._estimateOpinion(a, { ...b, traits: 'beautiful' }), 0);
  check('null trait entries are safe', app._estimateOpinion(a, { ...b, traits: [null, {}, 'beautiful'] }), 40);
  for (const [id, degree] of [['pretty', 1], ['beautiful', 2], ['ugly', -1], ['staggeringly_ugly', -2]]) {
    const older = { ...b, bioAge: 55 };
    check(id + ' romance raw/import parity', app._estimateRomanceChance(a, { ...older, traits: [id] }),
      app._estimateRomanceChance(a, { ...older, traits: [{ def: 'Beauty', degree }] }));
  }
  check('voice affects fight risk', app._estimateFightRisk(a, { ...b, traits: ['annoying_voice'] }) > app._estimateFightRisk(a, b));

  // Relation labels describe the other pawn from the selected pawn's perspective.
  const female = pawn('Female', { gender: 'Female' }), male = pawn('Male');
  for (const [def, forward, reverse] of [
    ['Parent', 'mother', 'son'], ['Child', 'daughter', 'father'],
    ['Grandparent', 'grandmother', 'grandson'], ['Grandchild', 'granddaughter', 'grandfather'],
    ['UncleOrAunt', 'aunt', 'nephew'], ['NephewOrNiece', 'niece', 'uncle'],
    ['Spouse', 'wife', 'husband'], ['Sibling', 'sister', 'brother'],
  ]) {
    const edge = { from: male.id, to: female.id, def, label: forward };
    check(def + ' forward label', app._relRelationLabel(edge, male.id, female), forward);
    check(def + ' reverse label', app._relRelationLabel(edge, female.id, male), reverse);
    check(def + ' stored label unchanged', edge.label, forward);
  }
  check('unknown mod relation keeps label', app._relRelationLabel({ from: 'a', to: 'b', def: 'ModRelation', label: 'mentor' }, 'b', a), 'mentor');
  const son = pawn('Son', { relations: [{ def: 'Parent', otherPawnRef: 'MotherL' }] });
  const mother = pawn('Mother', { gender: 'Female' });
  app.state.pawns = [son, mother];
  app._relNodes = [];
  app._buildRelationGraph();
  check('child drawer describes mother', app._relBuildPawnDetails(son).includes('>mother</span>'));
  check('mother drawer describes son', app._relBuildPawnDetails(mother).includes('>son</span>'));
  check('mother drawer does not mislabel son', !app._relBuildPawnDetails(mother).includes('>mother</span>'));

  // Empty and settled graphs must leave no pending animation loop; later data restarts it.
  const tick = () => {
    const next = frames.entries().next().value;
    if (!next) throw new Error('Expected a queued animation frame');
    frames.delete(next[0]); next[1]();
  };
  app._relCanvasDraw = () => { draws++; };
  app._relNodes = []; app._relEdges = [];
  app._relStartSim();
  check('empty graph has no frame', frames.size, 0);
  check('empty graph stopped', app._relSimRunning, false);
  const node = () => ({ id: 'moving', x: 10, y: 10, vx: 0, vy: 0 });
  app._relNodes = [node()];
  app._relStartSim(); app._relStartSim();
  check('start is idempotent', frames.size, 1);
  tick();
  check('moving graph continues', frames.size, 1);
  app._relNodes = [];
  tick();
  check('removing last node stops loop', frames.size, 0);
  check('removing last node clears frame ID', app._relRAF, null);
  check('removing last node stops simulation', app._relSimRunning, false);
  app._relNodes = [{ ...node(), pinned: true }];
  app._relStartSim(); tick();
  check('settled graph stops loop', frames.size, 0);
  check('settled graph draws final state', draws, 3);
  app._relNodes = [node()]; app._relStartSim();
  check('new data restarts graph', frames.size, 1);
  app._relStopSim();
  check('stop cancels queued frame', frames.size, 0);
  app._relStartSim(); app._relNodes = []; app._relStartSim();
  check('starting empty cancels previous frame', frames.size, 0);

  return { name: 'relations tab regressions', total, failures };
};
