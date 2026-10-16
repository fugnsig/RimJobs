const fs = require('fs');
const path = require('path');
const { loadScripts } = require('./_harness');

module.exports = function run() {
  let total = 0, failures = 0;
  const check = (label, condition) => {
    total++;
    if (!condition) { failures++; console.log('  FAIL', label); }
  };
  const container = { innerHTML: '' };
  const App = {
    state: { pawns: [], priorities: {}, precepts: {}, customJobs: [],
      settings: { sidebarWidth: 390, manualPriorities: true } },
    getTrait: () => null,
    getIdeoEffects: () => ({}),
    isIncapable: () => false,
    effectiveSkill: p => p.legacySkill || 0,
    _isPortrait: () => false,
  };
  const ctx = loadScripts(['data.js', 'engine.js', 'charts.js', 'app-render.js'], {
    App,
    document: { getElementById: id => id === 'view-dash' ? container : null },
    window: { innerWidth: 1600, innerHeight: 1000 },
  });
  const { Engine, Charts, PriorityScale, JOBS, SKILLS } = ctx;
  App._useOrBuildContextMap = map => map || new Map();
  const essential = JOBS.filter(j => j.important);
  const pawn = (id, role = 'none') => ({ id, role, traits: [] });
  const prioritiesFor = (pawns, value) => Object.fromEntries(pawns.map(p =>
    [p.id, Object.fromEntries(JOBS.map(j => [j.id, value]))]));
  const contextMap = (pawns, permission = 'allowed', availability = 'available') =>
    new Map(pawns.map(p => [p.id, {
      permission: () => ({ state: permission }),
      availability: () => ({ state: availability }),
    }]));
  const render = (pawns, priorities, map) => {
    App.state.pawns = pawns;
    App.state.priorities = priorities;
    App.renderDashboard(map || contextMap(pawns));
    return container.innerHTML;
  };

  const specialists = Array.from({ length: 40 }, (_, i) => pawn('s' + i, 'shooting'));
  const specialistMap = contextMap(specialists);
  App.getIdeoEffects = () => ({ mood: 50 });
  check('large specialist and mood bonuses cannot hide zero work coverage',
    Engine.calculateViability(specialists, prioritiesFor(specialists, null), {}, specialistMap) === 0);
  for (let count = 0; count <= essential.length; count++) {
    const priorities = prioritiesFor(specialists, null);
    essential.slice(0, count).forEach(j => { priorities.s0[j.id] = 1; });
    check(`score ceiling matches ${count}/${essential.length} covered essentials`,
      Engine.calculateViability(specialists, priorities, {}, specialistMap)
        === Math.floor(count / essential.length * 100));
  }
  App.getIdeoEffects = () => ({});
  const p = pawn('one');
  const map = contextMap([p]);
  const full = prioritiesFor([p], 1);
  check('fully covered baseline stays 50', Engine.calculateViability([p], full, {}, map) === 50);
  const noRole = { id: p.id, traits: [] };
  check('missing role is not counted as a specialist',
    Engine.calculateViability([noRole], full, {}, map) === 50);
  App.getIdeoEffects = () => ({ mood: -35 });
  check('situational ideology mood cannot pin fully covered survival at zero',
    Engine.calculateViability([p], full, {}, map) === 50);
  App.getIdeoEffects = () => ({});

  for (const value of [null, undefined, 0, -1, NaN, Infinity, 1.5, '1', true, 5]) {
    const priorities = prioritiesFor([p], value);
    const coverage = Engine.getCriticalWorkCoverage([p], priorities, map);
    check(`invalid priority ${String(value)} cannot establish coverage`,
      coverage.covered === 0 && !coverage.hasAssignments
      && Engine.getBottlenecks([p], priorities, map).filter(a => a.startsWith('NO COVERAGE:')).length === essential.length);
  }
  check('missing pawn priority map does not imply low-priority coverage',
    Engine.getBottlenecks([p], {}, map).every(a => a.startsWith('NO COVERAGE:')));

  for (let max = 4; max <= 9; max++) {
    PriorityScale.setManualMax(max);
    for (let value = 1; value <= max; value++) {
      const priorities = prioritiesFor([p], value);
      App.state.settings.manualPriorities = false;
      check(`Simple 1-${max}, enabled ${value}: coverage without numeric warnings`,
        Engine.getBottlenecks([p], priorities, map).length === 0
        && Engine.getCriticalWorkCoverage([p], priorities, map).covered === essential.length);
      App.state.settings.manualPriorities = true;
      check(`Manual 1-${max}, priority ${value}: preserves P1 warning policy`,
        Engine.getBottlenecks([p], priorities, map).filter(a => a.startsWith('Low priority')).length
          === (value === 1 ? 0 : essential.length));
    }
    check(`priority above configured 1-${max} range is not coverage`,
      !Engine.getCriticalWorkCoverage([p], prioritiesFor([p], max + 1), map).hasAssignments);
  }
  PriorityScale.setManualMax(4);

  const pair = [pawn('a'), pawn('b')];
  const conflictPriorities = prioritiesFor(pair, null);
  pair.forEach(worker => { conflictPriorities[worker.id].construction = 1; });
  App.state.settings.manualPriorities = false;
  const simpleGaps = Engine.getBottlenecks(pair, conflictPriorities, contextMap(pair));
  check('Simple mode still flags missing essential workers', simpleGaps.some(a => a.startsWith('NO COVERAGE:')));
  check('Simple mode does not infer conflicts from retained P1 values', !simpleGaps.some(a => a.startsWith('CONFLICT:')));
  App.state.settings.manualPriorities = true;
  check('Manual mode retains existing conflicts',
    Engine.getBottlenecks(pair, conflictPriorities, contextMap(pair)).some(a => a.startsWith('CONFLICT:')));

  for (const [permission, availability] of [['blocked', 'available'], ['allowed', 'unavailable']]) {
    const excludedMap = contextMap([p], permission, availability);
    const coverage = Engine.getCriticalWorkCoverage([p], full, excludedMap);
    check(`${permission}/${availability}: assignments are distinct from eligible coverage`,
      coverage.hasAssignments && coverage.covered === 0 && Engine.calculateViability([p], full, {}, excludedMap) === 0);
    const html = render([p], full, excludedMap);
    check(`${permission}/${availability}: zero score explains exclusion, not missing assignments`,
      html.includes('Priorities are set, but no essential jobs have an eligible assigned worker.')
      && !html.includes('No work priorities set yet.') && html.includes(`0/${essential.length} essential jobs covered.`));
  }
  check('unknown evidence retains provisional eligibility',
    Engine.getCriticalWorkCoverage([p], full, contextMap([p], 'unknown', 'unknown')).covered === essential.length);
  check('empty colony asks for pawns', render([], {}).includes('Add or import pawns'));
  check('unassigned colony asks for priorities', render([p], {}).includes('No work priorities set yet.'));
  const nonessentialOnly = prioritiesFor([p], null);
  nonessentialOnly[p.id][JOBS.find(j => !j.important).id] = 1;
  check('nonessential assignments are not described as no priorities',
    render([p], nonessentialOnly).includes('Priorities are set, but no essential jobs'));
  const partial = prioritiesFor([p], null);
  partial[p.id][essential[0].id] = 1;
  check('partial coverage explains remaining gaps even when score is zero',
    render([p], partial).includes('Some essential jobs lack an eligible assigned worker.'));
  App.getTrait = id => id === 'high_break_threshold' ? { breakThreshold: 1 } : null;
  const unstablePawn = { id: p.id, role: 'none', traits: ['high_break_threshold'] };
  check('full coverage with a high break threshold explains zero accurately',
    render([unstablePawn], full).includes('trait break-threshold modifiers reduce the planning score to zero.'));
  App.getTrait = () => null;
  check('dashboard no longer promises safety from score thresholds', !render([p], full).includes('70%+ safe'));

  const importedName = '<b data-review="marker">Custom & important</b>';
  App.state.customJobs = [{ id: 'custom_important', name: importedName, important: true }];
  const customCoverage = Engine.getCriticalWorkCoverage([p], full, map);
  check('important custom work contributes to coverage denominator',
    customCoverage.total === essential.length + 1 && customCoverage.covered === essential.length);
  check('missing important custom job reduces baseline score', Engine.calculateViability([p], full, {}, map) === 40);
  full[p.id].custom_important = 1;
  check('enabled custom work restores full coverage', Engine.calculateViability([p], full, {}, map) === 50);
  for (const width of [1600, 800, 420]) {
    ctx.window.innerWidth = width;
    const html = render([p], {});
    check(`imported alert text is escaped at width ${width}`,
      html.includes('&lt;b data-review=&quot;marker&quot;&gt;Custom &amp; important&lt;/b&gt;')
      && !html.includes(importedName));
  }
  App.state.customJobs = [];

  let projectionCalls = 0, fallbackCalls = 0;
  App._c5SkillProjection = ctxValue => { projectionCalls++; return { level: ctxValue.level }; };
  App.effectiveSkill = worker => { fallbackCalls++; return worker.legacySkill || 0; };
  const radarPawns = [{ id: 'known', legacySkill: 20 }, { id: 'unknown', legacySkill: 8 }];
  const radarMap = new Map([['known', { level: 12 }], ['unknown', { level: null }]]);
  const radar = Charts.renderColonyRadar(radarPawns, 200, radarMap);
  check('radar exposes keyboard-native skill disclosure and an accessible chart label',
    radar.includes('<details class="radar-details">') && radar.includes('<summary>Skill details and evidence</summary>')
    && radar.includes('role="img" aria-label='));
  check('details include full names for every chart skill',
    SKILLS.every(s => radar.includes(`<th scope="row">${s.name}`)));
  check('details share the chart average and disclose incomplete evidence',
    radar.includes('10.0 / 20 colony average') && radar.includes('<td>10.0</td>')
    && radar.includes('<span class="radar-evidence">Skill evidence incomplete for 1 pawn; legacy-compatible values shown.</span>'));
  check('accessible details do not repeat C5 or legacy calculations',
    projectionCalls === SKILLS.length * 2 && fallbackCalls === SKILLS.length);
  const corruptRadar = Charts.renderColonyRadar([null, undefined, [], 'bad', radarPawns[0]], 200, radarMap);
  check('invalid pawns are excluded with a context map present',
    corruptRadar.includes('12.0 / 20 colony average') && !corruptRadar.includes('NaN'));
  check('empty radar details explain missing data', Charts.renderColonyRadar([], 200, new Map()).includes('No pawns loaded.'));
  const completeRadar = Charts.renderColonyRadar([radarPawns[0]], 200, radarMap);
  check('complete radar values do not acquire an uncertainty notice', !completeRadar.includes('Skill evidence incomplete'));
  const css = fs.readFileSync(path.join(__dirname, '..', 'files', 'styles.css'), 'utf8');
  check('radar disclosure has a visible keyboard focus style', css.includes('.radar-details summary:focus-visible'));
  check('radar details use the app font and semantic theme colours',
    /\.radar-details \{[^}]*color: var\(--text\);[^}]*font-family: var\(--app-font-family\)/.test(css));
  check('radar table sizes columns from their content in narrow windows',
    /\.radar-details table \{[^}]*table-layout: auto/.test(css));
  const averageColumn = (css.match(/\.radar-details thead th:last-child, \.radar-details td \{([^}]*)\}/) || [])[1] || '';
  check('Average heading and numeric values stay on one line',
    averageColumn.includes('white-space: nowrap;') && averageColumn.includes('overflow-wrap: normal;')
    && averageColumn.includes('width: 1%;'));
  check('skill names and evidence retain wrapping space',
    /\.radar-details th, \.radar-details td \{[^}]*overflow-wrap: anywhere/.test(css)
    && !/\.radar-details th, \.radar-details td \{[^}]*white-space: nowrap/.test(css));

  return { name: 'Skills Web coverage, warnings, safety and accessibility', total, failures };
};
