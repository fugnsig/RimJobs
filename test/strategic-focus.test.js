/**
 * Colony Focus integration: deterministic preference changes over the existing
 * assignment engine without bypassing eligibility or sole-worker protection.
 */
const fs = require('fs');
const path = require('path');
const { loadScripts } = require('./_harness');

module.exports = function run() {
  let failures = 0, total = 0;
  const check = (label, condition) => {
    total++;
    if (!condition) { failures++; console.log('  FAIL', label); }
  };
  const equal = (label, actual, expected) => check(
    `${label}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`,
    JSON.stringify(actual) === JSON.stringify(expected));

  const App = {
    state: { customJobs: [], customGenes: {}, precepts: {} },
    effectiveSkill(pawn, skillId) { return Number((pawn.skills || {})[skillId]) || 0; },
    _passionValue(pawn, skillId) { return Number((pawn.passions || {})[skillId]) || 0; },
    _passionMeta(raw) { return { bucket: Number(raw) || 0 }; },
    getRole() { return { skillMods: {}, workSpeed: 0 }; },
    getXeno() { return { skillMods: {}, genes: [] }; },
    getTrait() { return null; },
    _resolveGeneDef() { return null; },
    getIdeoEffects() { return {}; },
    isIncapable() { return false; },
  };
  const ctx = loadScripts(['data.js', 'engine.js'], { App });
  const Engine = ctx.Engine;
  const jobs = [
    { id: 'construction', name: 'Construct', skill: 'construct', speedFormula: {}, important: true, cat: 'labor' },
    { id: 'mining', name: 'Mine', skill: 'mine', speedFormula: {}, important: false, cat: 'labor' },
    { id: 'doctoring', name: 'Doctor', skill: 'medicine', speedFormula: {}, important: true, cat: 'emergency' },
  ];
  const pawns = [
    { id: 'builder', skills: { construct: 18, mine: 5 }, passions: {}, speeds: { construction: 1.8, mining: 0.6 }, moodPreset: 'normal', traits: [] },
    { id: 'miner', skills: { construct: 3, mine: 18 }, passions: {}, speeds: { construction: 0.5, mining: 1.8 }, moodPreset: 'normal', traits: [] },
    { id: 'doctor', skills: { construct: 8, medicine: 18 }, passions: {}, speeds: { construction: 0.9, doctoring: 1.8 }, moodPreset: 'normal', traits: [] },
    { id: 'generalist', skills: { construct: 6, mine: 6 }, passions: {}, speeds: { construction: 0.75, mining: 0.75 }, moodPreset: 'normal', traits: [] },
    { id: 'blocked', skills: { construct: 20 }, passions: {}, speeds: { construction: 2 }, moodPreset: 'normal', traits: [], blocked: ['construction'] },
  ];
  Engine.calculateRealWorkSpeed = (pawn, job) => Number((pawn.speeds || {})[job.id]) || 0.25;
  const contextMap = new Map(pawns.map(pawn => [pawn.id, {
    permission(job) {
      const soleDoctorRule = job.id === 'doctoring' && pawn.id !== 'doctor';
      const explicitlyBlocked = (pawn.blocked || []).includes(job.id);
      return { state: soleDoctorRule || explicitlyBlocked ? 'blocked' : 'allowed' };
    },
    availability() { return { state: 'available' }; },
  }]));
  const assign = focus => {
    const priorities = {};
    Engine.runMinMaxAssignment(pawns, [], priorities, jobs, contextMap, focus);
    return priorities;
  };

  const baseline = assign(undefined);
  equal('Off focus preserves exact baseline', assign({ id: '', strength: 'strong' }), baseline);

  const normal = assign({ id: 'group:construction', strength: 'normal' });
  const strong = assign({ id: 'group:construction', strength: 'strong' });
  check('Normal Construction promotes a suitable additional worker',
    normal.generalist.construction < baseline.generalist.construction);
  check('best builder remains preferred', normal.builder.construction === 1
    && normal.builder.construction < normal.generalist.construction);
  check('incapable pawn is never assigned focused work', normal.blocked.construction === null
    && strong.blocked.construction === null);
  check('sole doctor is not promoted away from essential coverage',
    normal.doctor.construction === baseline.doctor.construction
    && strong.doctor.construction === baseline.doctor.construction);
  check('Strong has more influence than Normal',
    strong.generalist.construction < normal.generalist.construction
    && Object.values(strong).filter(row => row.construction === 1).length
      > Object.values(normal).filter(row => row.construction === 1).length);
  check('unrelated essential Doctor assignment is preserved', pawns.every(pawn =>
    normal[pawn.id].doctoring === baseline[pawn.id].doctoring
      && strong[pawn.id].doctoring === baseline[pawn.id].doctoring));

  const visibleConstructionBaseline = {};
  Engine.runMinMaxAssignment(pawns, [], visibleConstructionBaseline,
    [jobs[0]], contextMap, undefined);
  const visibleConstructionFocused = {};
  Engine.runMinMaxAssignment(pawns, [], visibleConstructionFocused,
    [jobs[0]], contextMap, {
      id: 'group:construction', strength: 'strong', protectionJobs: jobs,
    });
  check('hidden important jobs still protect their sole eligible worker',
    visibleConstructionFocused.doctor.construction
      === visibleConstructionBaseline.doctor.construction);

  const mining = assign({ id: 'group:mining', strength: 'normal' });
  check('Mining focus prefers the specialist', mining.miner.mining === 1
    && mining.miner.mining <= mining.builder.mining);
  check('turning focus Off restores baseline', JSON.stringify(assign({ id: '', strength: 'normal' })) === JSON.stringify(baseline));

  const farming = Engine.resolveStrategicFocus([
    { id: 'growing', name: 'Grow' }, { id: 'plant_cut', name: 'Plant Cut' },
  ], { id: 'group:farming', strength: 'normal' });
  check('Farming resolves to reviewed multi-job group', farming
    && farming.targetIds.has('growing') && farming.targetIds.has('plant_cut'));
  check('missing modded target fails safely', Engine.resolveStrategicFocus(jobs,
    { id: 'job:removed_mod_job', strength: 'strong' }) === null);

  const customJob = { id: 'job_modded', name: 'Modded Work', skill: 'construct', speedFormula: {}, important: false };
  const customPriorities = {};
  let customThrew = false;
  try {
    Engine.runMinMaxAssignment(pawns, [], customPriorities, [customJob], contextMap,
      { id: 'job:job_modded', strength: 'strong' });
  } catch (_) { customThrew = true; }
  check('custom direct focus does not crash', !customThrew);

  const planner = Engine.analyzeColony(pawns, baseline, jobs, contextMap,
    { id: 'group:construction', strength: 'normal' });
  check('Work Planner exposes active focus', planner.strategicFocus
    && planner.strategicFocus.label === 'Construction');
  check('focus recommendation is explainable', planner.recommendations.some(rec =>
    rec.strategicFocus === true && rec.reason.includes('Colony Focus: Construction')));

  const uiCtx = loadScripts(['data.js', 'app-priorities.js'], {
    App: { state: {} }, window: { innerWidth: 1200 },
    document: { getElementById: () => null, querySelectorAll: () => [] },
  });
  const ui = Object.assign(Object.create(uiCtx.App), {
    state: { settings: { strategicFocusId: 'job:removed', strategicFocusStrength: 'strong' } },
    _visibleJobs: () => jobs,
  });
  const reconciled = ui._strategicFocusConfig();
  check('stale persisted focus reconciles to Balanced', reconciled.id === ''
    && ui.state.settings.strategicFocusId === '');

  const prioritiesSource = fs.readFileSync(path.join(__dirname, '..', 'files', 'app-priorities.js'), 'utf8');
  const stylesSource = fs.readFileSync(path.join(__dirname, '..', 'files', 'styles.css'), 'utf8');
  const setter = prioritiesSource.slice(prioritiesSource.indexOf('setStrategicFocus(id)'),
    prioritiesSource.indexOf('setStrategicFocusStrength'));
  check('focus changes do not invalidate C4', !setter.includes('_c4InvalidateSnapshot'));
  check('production forwards the operation-owned context map', prioritiesSource.includes(
    'this._visibleJobs(), contextMap, this._strategicFocusConfig()'));
  check('toolbar selects render one explicit non-repeating arrow',
    stylesSource.includes('.priority-range-pill select {')
      && stylesSource.includes('.colony-focus-pill select {')
      && (stylesSource.match(/background-repeat: no-repeat;/g) || []).length >= 3);
  check('focus option groups have explicit native theme and readable colours',
    stylesSource.includes('.colony-focus-pill select optgroup')
      && stylesSource.includes('color-scheme: dark;')
      && stylesSource.includes('color-scheme: light;'));

  return { name: 'strategic Colony Focus', failures, total };
};
