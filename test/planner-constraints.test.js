const { loadScripts } = require('./_harness');

module.exports = function run() {
  let total = 0, failures = 0;
  const ok = (value, label) => { total++; if (!value) { failures++; console.log('  FAIL ' + label); } };
  const App = {
    state: { settings: {}, customGenes: {}, customTraits: {}, customJobs: [], priorities: {}, precepts: {},
      shiftTypes: ['Anything', 'Sleep', 'Work', 'Recreation'] },
    effectiveSkill: (p, skill) => p.skills?.[skill] || 0,
    _passionValue: (p, skill) => p.passions?.[skill] || 0,
    _passionMeta: value => ({ bucket: Number(value) || 0 }),
    getRole: () => ({ skillMods: {}, workSpeed: 0 }),
    getXeno: id => ({ genes: id === 'vampire' ? ['FireTerror'] : [], skillMods: {} }),
    getTrait: id => App.state.customTraits[id] || null,
    _resolveGeneDef: id => App.state.customGenes[id] || null,
    getIdeoEffects: () => ({}), isIncapable: () => false,
  };
  const { Engine, PriorityScale } = loadScripts(['data.js', 'engine.js', 'app-priorities.js', 'app-schedule.js'], { App });
  const research = { id: 'research', name: 'Research', skill: 'intel', speedFormula: {}, important: true, cat: 'maintenance' };
  const fire = { id: 'firefight', name: 'Firefight', skill: null, important: true, incapBlocks: [] };
  const doctor = { id: 'doctoring', name: 'Doctor', skill: 'medicine', important: true, incapBlocks: [] };
  const pawn = (id, extra = {}) => ({ id, name: id, traits: [], skills: { intel: 15, medicine: 10 }, passions: {},
    moodPreset: 'normal', bioAge: 25, speed: 1, ...extra });
  Engine.calculateRealWorkSpeed = p => p.speed;
  const context = pawns => new Map(pawns.map(p => [p.id, {
    permission: () => ({ state: p.blocked ? 'blocked' : 'allowed' }),
    availability: () => ({ state: p.downed ? 'unavailable' : 'available' }),
  }]));
  const people = [pawn('best', { speed: 2 }), pawn('next', { speed: 1.5 }), pawn('last')];
  const assign = (pawns = people, jobs = [research], focus) => {
    const priorities = {};
    Engine.runMinMaxAssignment(pawns, [], priorities, jobs, context(pawns), focus);
    return priorities;
  };
  const enabled = p => Object.values(p).filter(row => row.research != null).length;
  const baseline = assign();
  ok(enabled(baseline) === 3, 'unset research capacity retains prior assignment behaviour');
  for (const count of [0, 1, 2, 999]) {
    App.state.settings.researchBenchCount = count;
    const result = assign();
    ok(enabled(result) === Math.min(count, 3), 'bench count caps enabled research ' + count);
    if (count) ok(result.best.research !== null, 'strongest researcher retained');
    const capacity = Engine.calculateWorkCapacity(people, research, { best: { research: 1 }, next: { research: 1 }, last: { research: 1 } }, context(people));
    ok(capacity === [0, 2, 3.5, 4.5][[0, 1, 2, 999].indexOf(count)], 'research maths caps simultaneous contributions ' + count);
  }
  App.state.settings.researchBenchCount = 1;
  for (const max of [4, 9]) {
    PriorityScale.setManualMax(max);
    for (const strength of ['normal', 'strong']) ok(enabled(assign(people, [research], { id: 'job:research', strength })) === 1,
      'research focus cannot bypass bench count at priority scale ' + max);
  }
  PriorityScale.setManualMax(4);
  const blocked = [pawn('blocked', { speed: 5, blocked: true }), pawn('available')];
  ok(assign(blocked).blocked.research === null && assign(blocked).available.research !== null, 'bench slots respect C7 eligibility');
  const priorities = { best: { research: 1 }, next: { research: null }, last: { research: null } };
  const analysis = Engine.analyzeColony(people, priorities, [research], context(people), { id: 'job:research', strength: 'strong' });
  ok(!analysis.recommendations.some(r => r.pawnId !== 'best'), 'planner does not recommend additional researchers when full');
  ok(!Engine._canAddResearchAssignment('next', priorities) && Engine._canAddResearchAssignment('best', priorities), 'apply guard respects full benches');
  App.state.settings.researchBenchCount = 0;
  ok(Engine.analyzeColony(people, {}, [research], context(people)).gaps.length === 0, 'zero benches does not request research staffing');
  ok(!Engine._canAddResearchAssignment('best', priorities), 'zero benches rejects stale research recommendations');
  for (const invalid of [-1, 1.5, '2', {}, true, Infinity]) {
    App.state.settings.researchBenchCount = invalid;
    ok(Engine._researchBenchCount() === null, 'invalid persisted count is not interpreted as capacity');
  }
  App.state.settings.researchBenchCount = null;
  ok(JSON.stringify(assign()) === JSON.stringify(baseline), 'clearing count restores no-limit assignment');

  // Exact source identity, including templates, scanned keys and runtime suppression.
  App.state.customGenes.scanned = { defName: 'FireTerror' };
  App.state.customGenes.fake = { label: 'Pyrophobia' };
  App.state.customTraits.scanned = { defName: 'BOT_Pyrophobia' };
  App.state.customTraits.fake = { label: 'Pyrophobic' };
  for (const extra of [{ geneDefIds: ['FireTerror'] }, { geneDefIds: ['mod_gene_fireterror'] },
    { geneDefIds: ['scanned'] }, { xenotype: 'vampire', geneDefIds: [] },
    { traits: ['scanned'] }, { traits: ['mod_trait_bot_pyrophobia_0'] },
    { traits: ['imported'], traitRuntimeFacts: [{ appTraitId: 'imported', traitDefId: 'BOT_Pyrophobia' }] }]) {
    const afraid = pawn('afraid', extra), safe = pawn('safe');
    const result = assign([afraid, safe], [fire]);
    ok(result.afraid.firefight === null && result.safe.firefight === 1, 'automatic firefighting excludes active pyrophobia ' + JSON.stringify(extra));
    ok(!Engine._c7IsEligible(context([afraid]), afraid, fire) && !Engine._c7TemporalParticipates(afraid, fire, context([afraid])),
      'coverage excludes pyrophobic firefighter');
    ok(Engine._c7AnalyserEligible(afraid, research, context([afraid]).get(afraid.id)), 'pyrophobia does not block unrelated work');
  }
  for (const extra of [{ geneDefIds: ['FireWeakness'] }, { geneDefIds: ['fake'] }, { traits: ['fake'] },
    { xenotype: 'vampire', geneDefIds: ['OtherGene'] },
    { geneDefIds: ['FireTerror'], geneRuntimeFacts: [{ geneDefId: 'FireTerror', overriddenByGeneId: 'Other' }] },
    { geneDefIds: ['FireTerror'], geneRuntimeFacts: [{ geneDefId: 'FireTerror', active: { state: 'known', value: false } }] },
    { traits: ['scanned'], traitRuntimeFacts: [{ appTraitId: 'scanned', traitDefId: 'BOT_Pyrophobia', suppression: { state: 'known', value: true } }] },
    { traits: ['mod_trait_bot_pyrophobia_0'], traitRuntimeFacts: [{ traitDefId: 'BOT_Pyrophobia', suppressedBy: 'Gene_1' }] }]) {
    ok(!Engine._c7AvoidsFirefighting(pawn('safe', extra)), 'no false pyrophobia restriction ' + JSON.stringify(extra));
  }

  // Optional suggestions are independently applicable and make measurable progress.
  const sleep = start => Array.from({ length: 24 }, (_, h) => (h - start + 24) % 24 < 8 ? 1 : 0);
  const doctors = [pawn('a', { schedule: sleep(0) }), pawn('b', { schedule: sleep(0) }), pawn('c', { schedule: sleep(7) })];
  const map = () => Object.fromEntries(doctors.map(p => [p.id, p.schedule]));
  const resilience = () => Engine.analyzeTemporalResilience(doctors, [doctor], map(), context(doctors));
  const suggest = () => Engine.proposeTemporalAdjustments(doctors, [doctor], map(), resilience(), context(doctors));
  const suggestions = suggest();
  const optional = suggestions.find(p => p.type === 'fragile');
  ok(!!optional, 'fixture produces an optional improvement alongside gap suggestions');
  if (optional) {
    const target = doctors.find(p => p.id === optional.pawnId);
    ok(Engine.verifyProposalPrecondition(optional, target.schedule), 'fresh optional suggestion matches current schedule');
    ok(JSON.stringify(optional.precondition.schedule) !== JSON.stringify(optional.proposedSchedule), 'precondition is original, not proposed schedule');
    let saves = 0, renders = 0;
    const messages = [];
    App.state.pawns = doctors;
    App.toast = text => messages.push(text);
    App.triggerAutoSave = () => saves++;
    App.renderSchedule = () => { renders++; App._schedProposals = suggest(); };
    App._schedProposals = suggestions;
    const before = resilience();
    App._applyProposal(suggestions.indexOf(optional));
    const after = resilience();
    ok(JSON.stringify(target.schedule) === JSON.stringify(optional.proposedSchedule), 'button applies the proposed schedule');
    ok(after.fragileHours < before.fragileHours && after.gaps <= before.gaps, 'optional change helps without accepting gap suggestions');
    ok(before.fragileHours - after.fragileHours === optional.benefit.fragileHoursImproved, 'displayed benefit matches actual net improvement');
    ok(saves === 1 && renders === 1 && messages[0].includes('Shifted'), 'successful click saves, refreshes and confirms');
    ok(!App._schedProposals.some(p => p.pawnId === optional.pawnId && p.proposedSleep.start === optional.proposedSleep.start), 'accepted suggestion disappears after refresh');
    const current = JSON.stringify(target.schedule);
    App._schedProposals = [optional]; App._applyProposal(0);
    ok(JSON.stringify(target.schedule) === current && saves === 1, 'genuinely stale suggestion does not overwrite changes');
    ok(messages.at(-1).includes('Nothing was changed') && renders === 2, 'stale message clearly explains the result');
  }
  // With two doctors, moving fragile hours around is not an improvement.
  const pair = [pawn('x', { schedule: sleep(0) }), pawn('y', { schedule: sleep(8) })];
  const pairMap = Object.fromEntries(pair.map(p => [p.id, p.schedule]));
  const pairRes = Engine.analyzeTemporalResilience(pair, [doctor], pairMap, context(pair));
  ok(!Engine.proposeTemporalAdjustments(pair, [doctor], pairMap, pairRes, context(pair)).some(p => p.type === 'fragile'),
    'equal-benefit shifts are not endlessly offered as optional improvements');

  let opened = 0;
  App.openWorkPlanner = () => opened++;
  App.toast = () => {};
  App.triggerAutoSave = () => {};
  ok(App.setResearchBenchCount('2') && App.state.settings.researchBenchCount === 2 && opened === 1, 'manual bench input persists and refreshes planner');
  ok(!App.setResearchBenchCount('2.5') && App.state.settings.researchBenchCount === 2, 'fractional bench input rejected');
  ok(App.setResearchBenchCount('') && App.state.settings.researchBenchCount === null, 'blank input removes cap');
  return { name: 'planner capacity, fire avoidance and optional improvements', total, failures };
};
