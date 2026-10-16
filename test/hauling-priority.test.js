const { loadScripts } = require('./_harness');

module.exports = function run() {
  let total = 0, failures = 0;
  const ok = (value, label) => { total++; if (!value) { failures++; console.log('  FAIL ' + label); } };
  const App = {
    state: { settings: {}, customGenes: {}, customJobs: [], customTraits: {}, precepts: {}, priorities: {} },
    getXeno: () => ({ genes: [], skillMods: {} }), getRole: () => ({ skillMods: {} }),
    getTrait: () => null, getIdeoEffects: () => ({}), isIncapable: () => false,
    effectiveSkill: (p, id) => p.skills?.[id] || 0,
    _passionValue: () => 0, _passionMeta: () => ({ bucket: 0 }),
  };
  const { Engine, PriorityScale } = loadScripts(['data.js', 'engine.js', 'app-priorities.js'], { App });
  Engine.calculateRealWorkSpeed = () => 1;
  const haul = { id: 'hauling', name: 'Haul', important: true, skill: null, cat: 'maintenance' };
  const mine = { id: 'mining', name: 'Mine', important: false, skill: 'mine', cat: 'labor' };
  const cook = { id: 'cooking', name: 'Cook', important: true, skill: 'cook', cat: 'food' };
  const fire = { id: 'firefight', name: 'Firefight', skill: null, cat: 'emergency' };
  const doctor = { id: 'doctoring', name: 'Doctor', skill: 'medicine', cat: 'emergency', important: true };
  const pawn = (id, extra = {}) => ({ id, name: id, traits: [], moodPreset: 'normal',
    skills: { mine: 18, cook: 18, medicine: 18 }, passions: {}, ...extra });
  const context = pawns => new Map(pawns.map(p => [p.id, {
    permission: j => ({ state: (p.blocked || []).includes(j.id) ? 'blocked' : 'allowed' }),
    availability: () => ({ state: p.downed ? 'unavailable' : 'available' }),
  }]));
  const eligible = (pawns, jobs) => new Map(jobs.map(j => [j.id,
    pawns.filter(p => !(p.blocked || []).includes(j.id) && !p.downed)]));
  const plan = (pawns, jobs, priorities, focus) => Engine._haulingPriorityPlan(
    pawns, jobs, priorities, eligible(pawns, jobs), focus);
  const apply = (priorities, suggestion) => suggestion.changes.forEach(c => priorities[c.pawnId][c.jobId] = c.priority);

  const pawns = [pawn('a'), pawn('b')], jobs = [haul, mine, cook, fire, doctor];
  for (const max of [4, 9]) {
    PriorityScale.setManualMax(max);
    const priorities = {};
    Engine.runMinMaxAssignment(pawns, [], priorities, jobs, context(pawns));
    const lead = pawns.find(p => priorities[p.id].hauling === 1 && priorities[p.id].mining > 1 && priorities[p.id].cooking > 1);
    ok(!!lead, 'auto-assign gives a pawn hauling before competing routine work at scale ' + max);
    if (lead) {
      ok(priorities[lead.id].mining === PriorityScale.autoPriority(2), 'demotion uses configured semantic tier');
      ok(priorities[lead.id].firefight === 1 && priorities[lead.id].doctoring === 1, 'emergency work stays above hauling');
      ok(pawns.some(p => p.id !== lead.id && priorities[p.id].cooking === 1), 'another P1 cook retained');
    }
    const first = JSON.stringify(priorities);
    Engine.runMinMaxAssignment(pawns, [], priorities, jobs, context(pawns));
    ok(JSON.stringify(priorities) === first, 'repeat auto-assign is deterministic');
    const result = Engine.analyzeColony(pawns, priorities, jobs, context(pawns));
    ok(result.haulingPlan.status === 'ready', 'planner recognises protected hauling');
    ok(!result.recommendations.some(r => r.pawnId === result.haulingPlan.pawnId && ['mining', 'cooking'].includes(r.jobId)
      && r.suggestedPriority === 1), 'Apply All cannot immediately undo the hauler priority');
  }
  PriorityScale.setManualMax(4);
  const tie = { a: { hauling: 1, mining: 1 }, b: { hauling: 1, mining: 1 } };
  const suggestion = plan(pawns, [haul, mine], tie);
  ok(suggestion.status === 'suggested' && suggestion.changes.some(c => c.jobId === 'mining' && c.priority === 2),
    'existing Hauling P1 is insufficient when another routine job ties');
  apply(tie, suggestion);
  ok(plan(pawns, [haul, mine], tie).status === 'ready', 'applying full plan resolves the tie');

  const specialist = [pawn('cook'), pawn('hauler', { blocked: ['cooking'] })];
  const specialised = { cook: { hauling: 4, cooking: 1 }, hauler: { hauling: 4, cooking: null } };
  ok(plan(specialist, [haul, cook], specialised).pawnId === 'hauler', 'sole cook is not taken off cooking');
  const only = [pawn('solo')];
  ok(plan(only, [haul, cook], { solo: { hauling: 4, cooking: 2 } }).status === 'blocked',
    'sole essential worker remains protected even at P2');
  const focused = plan(pawns, [haul, mine], { a: { hauling: 4, mining: 1 }, b: { hauling: 4, mining: 1 } },
    { targetIds: new Set(['mining']) });
  ok(focused.status === 'blocked', 'hauling does not demote the selected focus');
  const hidden = { a: { hauling: 4, research: 1 }, b: { hauling: 4, research: 1 } };
  const hiddenBefore = JSON.stringify(hidden);
  ok(plan(pawns, [haul], hidden).status === 'blocked' && JSON.stringify(hidden) === hiddenBefore,
    'hidden research priorities are protected');
  ok(plan(pawns, [mine], tie) === null, 'hidden Haul column does not trigger edits');
  for (const extra of [{ downed: true }, { blocked: ['hauling'] }, { moodPreset: 'panic' }, { moodPreset: 'chill' }]) {
    const group = [pawn('excluded', extra), pawn('available')];
    const state = { excluded: { hauling: 4 }, available: { hauling: 4 } };
    ok(plan(group, [haul], state).pawnId === 'available', 'candidate respects eligibility or mood ' + JSON.stringify(extra));
  }
  App.state.settings.manualPriorities = false;
  ok(plan(pawns, [haul, mine], tie).status === 'simple', 'simple mode explains the limitation without pretending numbers reorder work');
  App.state.settings.manualPriorities = true;

  // UI recalculates a batch instead of applying stale stored changes.
  App.state.pawns = pawns;
  App.state.priorities = { a: { hauling: 1, mining: 1 }, b: { hauling: 1, mining: 1 } };
  App._visibleJobs = () => [haul, mine];
  App._strategicFocusConfig = () => ({ id: '' });
  App._c7PawnContextMap = () => context(pawns);
  let saved = 0, renders = 0;
  App._guardPriorityEdit = () => true;
  App._lockedPriorityActionAttrs = () => '';
  App._refreshPlanner = () => {};
  App.renderTable = () => renders++;
  App.triggerAutoSave = () => saved++;
  App.toast = () => {};
  ok(App.applyHaulingPriorityPlan() && saved === 1 && renders === 1, 'UI applies combined priority changes and saves once');
  const done = JSON.stringify(App.state.priorities);
  ok(!App.applyHaulingPriorityPlan() && saved === 1 && JSON.stringify(App.state.priorities) === done, 'repeat click cannot apply stale plan');
  App._guardPriorityEdit = () => false;
  ok(!App.applyHaulingPriorityPlan() && saved === 1, 'priority lock blocks dedicated hauling action');
  const html = App._optimizerHTML({ gaps: [], recommendations: [], singlePoints: [],
    haulingPlan: { status: 'suggested', message: '<img src=x onerror=bad>' } });
  ok(html.includes('&lt;img') && !html.includes('<img'), 'hauling explanation escapes pawn text');
  ok(html.includes('Prioritise one hauler'), 'planner exposes the complete fix as one action');
  ok(!html.includes('Colony looks good!'), 'hauling conflict does not receive an all-clear message');
  return { name: 'hauling priority and routine work starvation', total, failures };
};
