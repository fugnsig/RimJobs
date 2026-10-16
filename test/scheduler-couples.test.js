const { loadScripts } = require('./_harness');

module.exports = function run() {
  let total = 0, failures = 0;
  const ok = (condition, label) => {
    total++;
    if (!condition) { failures++; console.log('  FAIL ' + label); }
  };
  const App = {
    state: { shiftTypes: ['Anything', 'Sleep', 'Work', 'Recreation', 'Meditate'],
      priorities: {}, manualRelations: [], customGenes: {}, customTraits: {}, customJobs: [] },
    getXeno: () => ({ genes: [], uvSensitivity: 0 }),
    getTrait: () => null,
    getRole: () => ({ incap: [] }),
    isIncapable: () => false,
  };
  const { Engine } = loadScripts(['data.js', 'engine.js', 'app-pawns.js', 'app-schedule.js'], { App });
  const pawn = (id, extra = {}) => ({ id, name: id, loadID: 'Thing_' + id,
    bioAge: 25, traits: [], health: [], incapable: [], moodPreset: 'normal',
    xenotype: 'baseline', ...extra });
  const link = (a, b, def = 'Spouse') => {
    a.relations = [...(a.relations || []), { def, otherPawnRef: b.loadID }];
  };
  const clone = value => JSON.parse(JSON.stringify(value));
  const asleep = p => p.schedule.filter(type => type === 1).length;
  const overlap = (a, b) => a.schedule.filter((type, h) => type === 1 && b.schedule[h] === 1).length;
  const counts = p => App.state.shiftTypes.map((_, i) => p.schedule.filter(type => type === i).length);
  const coverage = pawns => Array.from({ length: 24 }, (_, h) => pawns
    .filter(p => !p.downed && !(p.bioAge != null && p.bioAge < 7) && p.schedule[h] !== 1).length);
  const verify = (pawns, report, baseline, label) => {
    const beforeCoverage = coverage(baseline), afterCoverage = coverage(pawns);
    ok(afterCoverage.every((n, h) => n > 0 || beforeCoverage[h] === 0), label + ': no new awake gaps');
    ok(Math.min(...afterCoverage) >= Math.min(1, ...beforeCoverage), label + ': existing round-the-clock coverage preserved');
    ok(report.minCoverage === Math.min(...afterCoverage), label + ': final coverage report accurate');
    ok(report.fullCoverage === afterCoverage.every(n => n > 0), label + ': full coverage report accurate');
    pawns.forEach((p, i) => {
      ok(JSON.stringify(counts(p)) === JSON.stringify(counts(baseline[i])), label + ': all activity budgets preserved ' + p.id);
      const row = report.pawns.find(r => r.id === p.id);
      if (row.mode === 'manual') {
        ok(JSON.stringify(p.schedule) === JSON.stringify(baseline[i].schedule), label + ': manual anchor unchanged');
      } else if (row.sleepHours) {
        ok(p.schedule.filter((type, h) => type === 1 && p.schedule[(h + 23) % 24] !== 1).length === 1,
          label + ': contiguous sleep ' + p.id);
        ok(Array.from({ length: row.sleepHours }, (_, h) => p.schedule[(row.sleepStart + h) % 24]).every(t => t === 1),
          label + ': sleep window report accurate ' + p.id);
        if (row.joyHours) ok(p.schedule[row.joyStart] === 3, label + ': recreation start report accurate ' + p.id);
        if (row.workHours) ok(p.schedule[row.workStart] === 2, label + ': work start report accurate ' + p.id);
      }
    });
    report.coupleSleep.forEach(pair => {
      const [a, b] = pair.pawnIds.map(id => pawns.find(p => p.id === id));
      ok(pair.overlapHours === overlap(a, b), label + ': overlap report accurate');
    });
  };
  const runCase = (pawns, manual = []) => {
    App.state.manualRelations = [];
    const baseline = clone(pawns).map(p => ({ ...p, relations: [] }));
    Engine.optimizeSchedules(baseline);
    App.state.manualRelations = manual;
    const report = Engine.optimizeSchedules(pawns);
    verify(pawns, report, baseline, 'case ' + total);
    return { report, baseline };
  };

  // A sleepless third colonist keeps the colony covered while partners align.
  const a = pawn('a'), b = pawn('b'), guard = pawn('guard', { geneDefIds: ['Neversleep'] });
  link(a, b); link(b, a, 'Lover');
  const aligned = runCase([a, b, guard]);
  ok(aligned.report.coupleSleep.length === 1, 'reciprocal and differently labelled active edges deduplicated');
  ok(overlap(a, b) === 8 && overlap(a, b) > overlap(...aligned.baseline), 'supporting coverage enables full overlap');
  ok(a.schedule[23] === 1 && a.schedule[0] === 1, 'aligned block crosses midnight');

  const two = [pawn('a'), pawn('b')]; link(...two);
  runCase(two);
  ok(overlap(...two) === 0, 'two sleeping colonists cannot overlap without opening an awake gap');

  const short = [pawn('a'), pawn('b', { geneDefIds: ['LowSleep'] }), clone(guard)]; link(short[0], short[1]);
  runCase(short);
  ok(asleep(short[1]) === 3 && overlap(short[0], short[1]) === 3, 'short sleeper aligns without gaining sleep hours');

  // A fixed preset anchors the flexible partner, even when it sorts later.
  const fixed = Array.from({ length: 24 }, (_, h) => h >= 23 || h < 7 ? 1 : 0);
  const manual = [pawn('a'), pawn('b', { moodPreset: 'chill', schedule: fixed }), clone(guard)];
  const manualResult = runCase(manual, [{ from: 'b', to: 'a', def: 'Fiance' }]);
  ok(manualResult.report.coupleSleep.length === 1 && overlap(manual[0], manual[1]) === 8,
    'manual relationship and fixed partner schedule align');
  ok(JSON.stringify(manual[1].schedule) === JSON.stringify(fixed), 'original manual schedule preserved exactly');

  for (const extra of [
    { traits: ['night_owl'] }, { geneDefIds: ['UVSensitivity_Intense'] },
    { geneDefIds: ['VRE_Photosynthesis'] },
    { traits: ['night_owl'], geneDefIds: ['VRE_Photosynthesis'] },
  ]) {
    const group = [pawn('a', extra), pawn('b'), clone(guard)]; link(group[0], group[1]);
    const { baseline } = runCase(group);
    const awakeDuring = (p, hours) => hours.filter(h => p.schedule[h] !== 1).length;
    const daylight = [6,7,8,9,10,11,12,13,14,15,16,17];
    if ((extra.traits || []).includes('night_owl')) {
      ok(awakeDuring(group[0], [11,12,13,14,15,16,17]) <= awakeDuring(baseline[0], [11,12,13,14,15,16,17]),
        'Night Owl awake penalty preserved');
    }
    if ((extra.geneDefIds || []).includes('UVSensitivity_Intense')) {
      ok(awakeDuring(group[0], daylight) <= awakeDuring(baseline[0], daylight), 'UV penalty preserved');
    }
    if ((extra.geneDefIds || []).includes('VRE_Photosynthesis')) {
      ok(awakeDuring(group[0], daylight) >= awakeDuring(baseline[0], daylight), 'Photosynthesis daylight preference preserved');
    }
  }

  const noSleep = [pawn('a'), pawn('b', { geneDefIds: ['Neversleep'] })]; link(...noSleep);
  const noSleepResult = runCase(noSleep);
  ok(noSleepResult.report.coupleSleep[0].overlapHours === 0 && asleep(noSleep[1]) === 0,
    'sleepless partner gets no invented sleep');

  for (const extra of [{ dead: true }, { downed: true }, { bioAge: 2 }, { bioAge: 12 }, { bioAge: 17 }]) {
    const group = [pawn('a'), pawn('b', extra), clone(guard)]; link(group[0], group[1]);
    ok(runCase(group).report.coupleSleep.length === 0, 'ineligible partner excluded ' + JSON.stringify(extra));
  }
  const missingAge = [pawn('a', { bioAge: null }), pawn('b'), clone(guard)]; link(missingAge[0], missingAge[1]);
  ok(runCase(missingAge).report.coupleSleep.length === 1, 'manual pawn without age retains explicit partner relationship');

  const invalid = [pawn('a', { relations: [null, {}, { def: 'ExSpouse', otherPawnRef: 'Thing_b' },
    { def: 'ExLover', otherPawnRef: 'Thing_b' }, { def: 'ModLover', otherPawnRef: 'Thing_b' },
    { def: 'Lover', otherPawnRef: 'Thing_absent' }, { def: 'Lover', otherPawnRef: 'Thing_a' }] }), pawn('b')];
  const invalidResult = runCase(invalid, [null, {}, { from: 'a', to: 'absent', def: 'Spouse' }]);
  ok(invalidResult.report.coupleSleep.length === 0, 'invalid/ex/off-map/self relations ignored');
  ok(JSON.stringify(invalid.map(p => p.schedule)) === JSON.stringify(invalidResult.baseline.map(p => p.schedule)),
    'no eligible couple leaves original scheduler output unchanged');

  const group = [pawn('a'), pawn('b'), pawn('c'), clone(guard)];
  link(group[0], group[1]); link(group[1], group[2], 'Lover');
  const repeat = clone(group);
  const groupResult = runCase(group);
  const again = runCase(repeat);
  ok(groupResult.report.coupleSleep.length === 2, 'multiple partners retain distinct pair reports');
  ok(groupResult.report.coupleSleep.every(pair => {
    const [x, y] = pair.pawnIds.map(id => groupResult.baseline.find(p => p.id === id));
    return pair.overlapHours >= overlap(x, y);
  }), 'aligning a partner never worsens another pair');
  ok(JSON.stringify(group.map(p => p.schedule)) === JSON.stringify(repeat.map(p => p.schedule))
    && JSON.stringify(groupResult.report.coupleSleep) === JSON.stringify(again.report.coupleSleep), 'deterministic repeat');

  App.state.pawns = [a, b, guard];
  a.name = '<script>bad</script>';
  App._schedRationale = aligned.report;
  const html = App._schedSummaryHTML();
  ok(html.toLowerCase().includes('&lt;script&gt;bad&lt;/script&gt;') && !html.toLowerCase().includes('<script>'), 'partner names escaped');
  ok(html.includes('8h') && html.includes('Scheduled overlap does not confirm a shared bed'), 'summary reports overlap without inferring a bed');
  App.state.pawns = [a, guard];
  ok(!App._schedSummaryHTML().includes('scheduled sleep overlap'), 'deleted partner omitted from summary');
  return { name: 'couple sleep alignment', total, failures };
};
