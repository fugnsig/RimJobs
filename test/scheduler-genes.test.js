const { loadScripts } = require('./_harness');

module.exports = function run() {
  let total = 0, failures = 0;
  const ok = (condition, label) => {
    total++;
    if (!condition) { failures++; console.log('  FAIL ' + label); }
  };
  const xenos = {
    baseline: { genes: [], uvSensitivity: 0 },
    photo: { genes: ['VRE_Photosynthesis'], uvSensitivity: 0 },
    uv: { genes: ['UVSensitivity_Intense'], uvSensitivity: 2 },
    never: { genes: ['Neversleep'], uvSensitivity: 0 },
  };
  const App = {
    state: {
      shiftTypes: ['Anything', 'Sleep', 'Work', 'Recreation', 'Meditate'],
      priorities: {}, customGenes: {
        mod_gene_vre_photosynthesis: { id: 'mod_gene_vre_photosynthesis', label: 'Photosynthesis' },
        mod_gene_neversleep: { id: 'mod_gene_neversleep', disablesNeeds: ['Rest'] },
        mod_gene_lowsleep: { id: 'mod_gene_lowsleep' },
        mod_gene_sleepy: { id: 'mod_gene_sleepy' },
        mod_gene_verysleepy: { id: 'mod_gene_verysleepy' },
        fake: { id: 'fake', label: 'Sleepless' },
        unrelated: { id: 'unrelated', label: 'Photosynthesis' },
      },
      customXenotypes: xenos, customTraits: {}, customJobs: [],
    },
    getXeno(id) { return xenos[id] || xenos.baseline; },
    getTrait() { return null; },
    getRole() { return { incap: [] }; },
    isIncapable() { return false; },
  };
  const StructuralStatResolver = {
    resolve(_, statDefId) {
      return { statDefId, state: 'resolved', completeness: 'complete',
        resolvedPrefixValue: 1, frontier: null, applied: [], unresolved: [] };
    },
  };
  const ctx = loadScripts(['data.js', 'capability-evidence.js',
    'temporal-profile-resolver.js', 'engine.js', 'app-pawns.js'], { App, StructuralStatResolver });
  const { Engine, CapabilityEvidence: CE } = ctx;
  const pawn = (id, extra = {}) => ({ id, name: id, xenotype: 'baseline', bioAge: 25,
    traits: [], health: [], incapable: [], moodPreset: 'normal', ...extra });
  const canonical = pawns => new Map(pawns.map(p => [p.id, { c5Context: {
    pawnEvidence: {
      effects: [...CE.fromGenes(p).effects, ...CE.fromTraits(p).effects, ...CE.fromXenotype(p).effects],
      temporalCoverage: Object.fromEntries(['restNeed', 'windows', 'conditions', 'recreation', 'activities']
        .map(family => [family, { completeness: 'complete', unresolvedEvidence: [] }])),
    },
  } }]));
  const optimise = (pawns, withContext = true) => Engine.optimizeSchedules(pawns,
    withContext ? { contextMap: canonical(pawns) } : {});
  const sleepCount = p => p.schedule.filter(type => type === 1).length;
  const daylightSleep = p => p.schedule.slice(6, 18).filter(type => type === 1).length;
  const checkSchedule = (p, report) => {
    ok(p.schedule.length === 24 && p.schedule.every(type => Number.isInteger(type) && type >= 0 && type < 5),
      p.id + ': valid 24-hour schedule');
    const record = report.pawns.find(row => row.id === p.id);
    if (!record || record.mode === 'manual' || record.mode === 'downed' || record.mode === 'baby') return;
    ok(sleepCount(p) === record.sleepHours, p.id + ': actual sleep matches report');
    if (record.sleepHours) {
      const starts = p.schedule.filter((type, h) => type === 1 && p.schedule[(h + 23) % 24] !== 1).length;
      ok(starts === 1, p.id + ': one contiguous sleep block across midnight');
      ok(Array.from({ length: record.sleepHours }, (_, h) => p.schedule[(record.sleepStart + h) % 24])
        .every(type => type === 1), p.id + ': reported sleep window is accurate');
    }
    ok(p.schedule.filter(type => type === 2).length === record.workHours, p.id + ': work budget preserved');
    ok(p.schedule.filter(type => type === 3).length === record.joyHours, p.id + ': recreation budget preserved');
  };

  // Installed VRE Phytokin GeneDefs_Archite.xml: VRE_Photosynthesis reduces hunger
  // in sunlight. It does not suppress Rest and is a daylight planning preference.
  for (const withContext of [false, true]) {
    for (const extra of [
      { xenotype: 'photo' },
      { geneDefIds: ['VRE_Photosynthesis'] },
      { geneDefIds: ['mod_gene_vre_photosynthesis'] },
    ]) {
      const p = pawn('photo-' + total, extra);
      const report = optimise([p], withContext);
      ok(daylightSleep(p) === 0, p.id + ': awake throughout daylight');
      ok(report.pawns[0].mode === 'day', p.id + ': assigned to day pool');
      ok(report.pawns[0].drivers.some(text => text.startsWith('Photosynthesis')), p.id + ': explains daylight preference');
      ok(sleepCount(p) === 8, p.id + ': photosynthesis does not remove sleep');
      checkSchedule(p, report);
    }
    // Vanilla GeneDefs_Spectrum.xml: rest drain factors 0.4, 1.4, 1.8;
    // Neversleep disables Rest. Durations are planner estimates, not game constants.
    for (const [gene, hours] of [['LowSleep', 3], ['Sleepy', 10], ['VerySleepy', 11], ['Neversleep', 0]]) {
      const p = pawn(gene + withContext, { geneDefIds: [gene] });
      const report = optimise([p], withContext);
      ok(sleepCount(p) === hours, gene + ': appropriate sleep duration');
      checkSchedule(p, report);
    }
    for (const gene of ['LowSleep', 'Neversleep', 'gene_no_sleep']) {
      const p = pawn('inactive-' + gene, { geneDefIds: [gene], geneRuntimeFacts: [
        { geneDefId: gene, overriddenByGeneId: 'replacement', active: { state: 'known', value: false } },
      ] });
      optimise([p], withContext);
      ok(sleepCount(p) === 8, p.id + ': overridden gene does not change rest');
    }
    const empty = pawn('explicit-empty', { xenotype: 'never', geneDefIds: [] });
    optimise([empty], withContext);
    ok(sleepCount(empty) === 0, 'default empty gene list preserves a manually selected xenotype');
    const uv = pawn('underground-uv', { xenotype: 'uv', traits: ['undergrounder'] });
    const uvReport = optimise([uv], withContext);
    ok(daylightSleep(uv) === 8 && uvReport.pawns[0].mode === 'night', 'Undergrounder does not remove UV sensitivity');
    checkSchedule(uv, uvReport);
    const removedUV = pawn('removed-uv', { xenotype: 'uv', geneDefIds: ['VRE_Photosynthesis'] });
    optimise([removedUV], withContext);
    ok(daylightSleep(removedUV) === 0, 'actual genes override stale xenotype UV summary');
  }

  for (const genes of [['fake'], ['unrelated'], ['NotLowSleep'], ['DarkVision'], ['CaveDweller'], ['Deathrest']]) {
    const p = pawn('neutral-' + genes[0], { geneDefIds: genes });
    const report = optimise([p]);
    ok(sleepCount(p) === 8 && report.pawns[0].mode === 'day', 'no invented shift effect for ' + genes[0]);
  }
  for (const extra of [
    { traits: ['night_owl'], geneDefIds: ['VRE_Photosynthesis'] },
    { geneDefIds: ['VRE_Photosynthesis', 'UVSensitivity_Mild'] },
  ]) {
    const p = pawn('conflict-' + total, extra);
    const report = optimise([p]);
    ok(report.pawns[0].mode === 'night', 'awake penalties take priority over daylight benefit');
    ok(report.pawns[0].drivers.some(text => text.includes('conflicts')), 'gene conflict is explained');
    checkSchedule(p, report);
  }
  const inactivePhoto = pawn('inactive-photo', { geneDefIds: ['VRE_Photosynthesis'], geneRuntimeFacts: [
    { geneDefId: 'VRE_Photosynthesis', active: { state: 'known', value: false } },
  ] });
  ok(!Engine._c7SchedulerGenePolicy(inactivePhoto).hasPhotosynthesis, 'inactive Photosynthesis contributes no preference');
  const quickSleepy = pawn('quick-sleepy', { traits: ['quick_sleeper'], geneDefIds: ['VerySleepy'] });
  optimise([quickSleepy]);
  ok(sleepCount(quickSleepy) > 6 && sleepCount(quickSleepy) < 11, 'Quick Sleeper and Very Sleepy combine');
  for (const gene of ['LowSleep', 'Neversleep', 'Sleepy']) {
    const p = pawn('photo-work-' + gene, { geneDefIds: ['VRE_Photosynthesis', gene] });
    const report = optimise([p]);
    ok(p.schedule.slice(6, 18).filter(type => type === 2).length === 8,
      gene + ': Photosynthesis keeps its work block in daylight');
    checkSchedule(p, report);
  }

  for (const size of [1, 2, 8, 40]) {
    const pawns = Array.from({ length: size }, (_, i) => pawn('colony-' + size + '-' + i,
      i % 3 === 0 ? { xenotype: 'photo' } : i % 3 === 1 ? { traits: ['night_owl'] } : {}));
    const report = optimise(pawns);
    pawns.forEach(p => {
      checkSchedule(p, report);
      if (p.xenotype === 'photo') ok(daylightSleep(p) === 0, 'coverage cannot displace Photosynthesis into night');
      if (p.traits.includes('night_owl')) ok(p.schedule.slice(11, 18).every(type => type === 1), 'coverage cannot undo Night Owl sleep');
    });
    const minimum = Math.min(...Array.from({ length: 24 }, (_, h) => pawns.filter(p => p.schedule[h] !== 1).length));
    ok(report.minCoverage === minimum && report.fullCoverage === (minimum > 0), 'coverage report matches actual schedules');
    if (size === 1) ok(report.gapsRepaired === 0 && !report.fullCoverage, 'a lone sleeping pawn cannot repair its own coverage');
  }
  const manual = pawn('manual-photo', { xenotype: 'photo', moodPreset: 'night', schedule: Array(24).fill(2) });
  const baby = pawn('baby', { bioAge: 1, traits: ['night_owl'], xenotype: 'photo' });
  const downed = pawn('downed', { downed: true, xenotype: 'uv' });
  const report = optimise([manual, baby, downed]);
  ok(manual.schedule.every(type => type === 2), 'explicit manual preset is preserved');
  ok(baby.schedule.every(type => type === 0) && downed.schedule.every(type => type === 0), 'babies and downed pawns have free schedules');
  ok(report.minCoverage === 1, 'babies and downed pawns do not staff colony coverage');

  const flexible = pawn('repair-flexible');
  const ordinaryPair = [pawn('ordinary-a'), pawn('ordinary-b')];
  const staggerReport = optimise(ordinaryPair);
  ok(staggerReport.fullCoverage && staggerReport.gapsRepaired === 0,
    'initial staggering rewards waking in uncovered hours');
  const owlUV = pawn('owl-uv', { traits: ['night_owl'], xenotype: 'uv' });
  optimise([owlUV]);
  ok(daylightSleep(owlUV) === 8 && owlUV.schedule.slice(11, 18).every(type => type === 1),
    'overlapping Night Owl and UV penalties both influence the sleep window');
  const shortSleeper = pawn('repair-manual', { moodPreset: 'chill',
    schedule: Array.from({ length: 24 }, (_, h) => h < 3 ? 1 : 0) });
  const repairReport = optimise([flexible, shortSleeper]);
  ok(repairReport.gapsRepaired === 3 && repairReport.fullCoverage,
    'whole-block repair closes all three gaps without creating another');
  checkSchedule(flexible, repairReport);
  ok(flexible.schedule[repairReport.pawns[0].workStart] === 2
    && flexible.schedule[repairReport.pawns[0].joyStart] === 3,
  'successful repair updates work and recreation report windows');

  const packed = pawn('packed', { traits: ['depressive', 'very_neurotic'],
    health: [{ def: 'Hediff_Psylink' }] });
  App.state.priorities.packed = { doctoring: 1, cooking: 1, cleaning: 1, hauling: 1, research: 1 };
  const packedReport = optimise([packed], false);
  ok(!packed.schedule.includes(0) && sleepCount(packed) === 8,
    'gap repair cannot delete sleep when there is no free hour to replace it');
  checkSchedule(packed, packedReport);

  const photoDoc = pawn('photo-doc', { xenotype: 'photo' });
  optimise([photoDoc]);
  const jobs = [{ id: 'doctoring', name: 'Doctoring', incapBlocks: [] }];
  const schedules = { [photoDoc.id]: photoDoc.schedule };
  const backup = pawn('backup', { schedule: photoDoc.schedule.slice() });
  schedules[backup.id] = backup.schedule;
  const resilience = Engine.analyzeTemporalResilience([photoDoc, backup], jobs, schedules);
  const proposals = Engine.proposeTemporalAdjustments([photoDoc, backup], jobs, schedules, resilience);
  ok(proposals.length > 0, 'fixture offers a feasible coverage proposal');
  ok(proposals.every(proposal => {
    if (proposal.pawnId !== photoDoc.id) return true;
    const penalty = Engine._shiftPenalties(photoDoc, proposal.proposedSchedule, 1);
    return penalty.daylightSleepHours === 0;
  }), 'follow-up proposals preserve daylight preference');
  return { name: 'scheduler genes and sensible shift constraints', total, failures };
};
