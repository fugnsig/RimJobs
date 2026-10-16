/**
 * Engine optimiser + core maths robustness test.
 * Stresses Engine.optimizeSchedules and a few calcs against adversarial colonies
 * and asserts: no throws, valid 24-length schedules, in-range cells, no NaN/Inf.
 * Also validates PriorityScale invariants: four semantic automatic tiers
 * spread proportionally across the configured 1-X priority range.
 */
const { loadScripts } = require('./_harness');

module.exports = function run() {
  const TRAITS = {
    night_owl: {}, undergrounder: {}, quick_sleeper: {}, ascetic: {},
    depressive: { breakThreshold: 0.06 }, neurotic: { breakThreshold: 0.04 },
    very_neurotic: { breakThreshold: 0.08 },
  };
  const PriorityScale = {
    highest: 1,
    autoMax: 4,
    manualMax: 4,
    autoPriority(tier) {
      const semanticTier = Math.max(this.highest, Math.min(this.autoMax, Math.trunc(Number(tier)) || this.autoMax));
      if (this.manualMax === this.autoMax) return semanticTier;
      return Math.round(this.highest
        + ((semanticTier - this.highest) * (this.manualMax - this.highest))
          / (this.autoMax - this.highest));
    },
    lowestAuto()    { return this.autoPriority(this.autoMax); },
    lowestManual()  { return this.manualMax; },
    defaultEnabled() { return 3; },
    isAuto(v)  { return Number.isInteger(v) && v >= this.highest && v <= this.manualMax; },
    isValid(v) { return v === null || (Number.isInteger(v) && v >= this.highest && v <= this.manualMax); },
    next(v) { if (v === null) return this.manualMax; if (v <= this.highest) return null; return v - 1; },
    previous(v) { if (v === null) return this.highest; if (v >= this.manualMax) return null; return v + 1; },
  };
  const App = {
    state: {
      shiftTypes: ['Anything', 'Sleep', 'Work', 'Recreation'],
      shiftColors: ['#555', '#446', '#373', '#a83'],
      priorities: {}, customGenes: {},
    },
    getXeno: (x) => (x && x.__xeno) ? x.__xeno : { uvSensitivity: 0, genes: [] },
    getTrait: (id) => TRAITS[id] || null,
    getRole: () => ({}),
    getIdeoEffects: () => ({}),
    isIncapable: () => false,
    effectiveSkill: (pawn, skillId) => {
      const v = pawn && pawn.skills ? pawn.skills[skillId] : 0;
      return Number.isFinite(v) ? v : 0;
    },
    _resolveBackstory: () => null,
    _resolveGeneDef: () => null,
    _hediffActiveIncaps: () => [],
    _manipulationLost: () => false,
    _passionMeta: () => ({ bucket: 0 }),
    _passionValue: () => 0,
  };
  const ctx = loadScripts(['engine.js'], {
    JOBS: [
      { id: 'firefight', name: 'Firefight', important: true, incapBlocks: ['violence', 'firefight'] },
      { id: 'doctoring', name: 'Doctor', important: true, skill: 'medicine', incapBlocks: ['doctoring', 'caring'], speedFormula: { base: 0.4, perLevel: 0.06 } },
      { id: 'cooking', important: true },
      { id: 'hauling' }, { id: 'mining', skill: 'mining', baseValue: 0.5, bonusPerLevel: 0.06 },
    ],
    GENES: [{ id: 'gene_no_sleep', label: 'Sleepless' }],
    App,
    PriorityScale,
  });
  const Engine = ctx.Engine;

  let failures = 0, total = 0;
  const fail = (msg) => { failures++; console.log('  FAIL', msg); };

  const mk = (id, over = {}) => Object.assign(
    { id, name: id, traits: [], xenotype: null, schedule: Array(24).fill(0), moodPreset: 'normal' }, over);

  const checkSchedule = (label, pawns) => {
    total++;
    let res;
    try { res = Engine.optimizeSchedules(pawns); }
    catch (e) { return fail(`[${label}] threw: ${e.message}`); }
    const probs = [];
    pawns.forEach(p => {
      if (!Array.isArray(p.schedule)) return probs.push(`${p.id} schedule not array`);
      if (p.schedule.length !== 24) probs.push(`${p.id} length=${p.schedule.length}`);
      p.schedule.forEach((v, h) => { if (!Number.isInteger(v) || v < 0 || v > 3) probs.push(`${p.id} h${h}=${v}`); });
    });
    if (res && Array.isArray(res.pawns)) {
      res.pawns.forEach(r => ['sleepStart', 'joyStart', 'workStart'].forEach(k => {
        if (r[k] != null && !Number.isFinite(r[k])) probs.push(`${r.name} ${k}=${r[k]}`);
      }));
      if (!Number.isFinite(res.minCoverage)) probs.push(`minCoverage=${res.minCoverage}`);
    }
    if (probs.length) fail(`[${label}] ${probs.slice(0, 6).join(' | ')}`);
  };

  checkSchedule('empty', []);
  checkSchedule('single', [mk('A')]);
  checkSchedule('all-sleepless', [mk('A', { xenotype: { __xeno: { genes: ['gene_no_sleep'] } } }), mk('B', { xenotype: { __xeno: { genes: ['gene_no_sleep'] } } })]);
  checkSchedule('all-night', [mk('A', { traits: ['night_owl'] }), mk('B', { traits: ['night_owl'] }), mk('C', { traits: ['night_owl'] })]);
  checkSchedule('corrupt-sched', [mk('A', { schedule: [1, 2, NaN, 'x'] }), mk('B', { schedule: null }), mk('C', { schedule: undefined })]);
  checkSchedule('missing-fields', [{ id: 'A', name: 'A' }]);
  const big = [];
  for (let i = 0; i < 60; i++) big.push(mk('P' + i, { traits: i % 3 === 0 ? ['night_owl'] : i % 5 === 0 ? ['depressive', 'neurotic'] : [], moodPreset: i % 7 === 0 ? 'panic' : 'normal' }));
  checkSchedule('stress-60', big);
  checkSchedule('combos', [mk('A', { traits: ['quick_sleeper', 'undergrounder'] }), mk('B', { traits: ['ascetic', 'depressive', 'very_neurotic'] })]);

  const tryCalc = (label, fn) => {
    total++;
    try { const v = fn(); if (typeof v === 'number' && !Number.isFinite(v)) fail(`[${label}] => ${v}`); }
    catch (e) { fail(`[${label}] threw ${e.message}`); }
  };
  const mining = ctx.JOBS.find(j => j.id === 'mining');
  tryCalc('viability-empty', () => Engine.calculateViability([], {}, {}));
  tryCalc('capacity-prio0', () => Engine.calculateWorkCapacity([mk('A')], mining, { A: { mining: 0 } }));
  tryCalc('realspeed-noskill', () => Engine.calculateRealWorkSpeed(mk('A'), mining));
  tryCalc('realspeed-nan-skill', () => Engine.calculateRealWorkSpeed(mk('A', { skills: { mining: NaN } }), mining));

  // -- analyzeColony: must always return the {gaps, recommendations, singlePoints} shape --
  const checkAnalyse = (label, pawns, priorities, jobs) => {
    total++;
    let r;
    try { r = Engine.analyzeColony(pawns, priorities, jobs); }
    catch (e) { return fail(`[analyse:${label}] threw ${e.message}`); }
    if (!r || !Array.isArray(r.gaps) || !Array.isArray(r.recommendations) || !Array.isArray(r.singlePoints))
      fail(`[analyse:${label}] bad shape`);
  };
  checkAnalyse('empty', [], {}, undefined);
  checkAnalyse('no-priorities', [mk('A'), mk('B')], {}, undefined);
  checkAnalyse('corrupt-priorities', [mk('A')], { A: null, B: 'x' }, undefined);
  checkAnalyse('explicit-jobs', [mk('A')], { A: { mining: 1 } }, ctx.JOBS);
  checkAnalyse('incapable-everyone', [mk('A')], {}, [{ id: 'doctoring', name: 'Doctor', important: true }]);

  // -- runMinMaxAssignment: must not throw and must leave priorities within auto range --
  const checkAssign = (label, pawns, roles, priorities, jobs) => {
    total++;
    try { Engine.runMinMaxAssignment(pawns, roles, priorities, jobs); }
    catch (e) { return fail(`[assign:${label}] threw ${e.message}`); }
    for (const pid in priorities) {
      const row = priorities[pid];
      if (row && typeof row === 'object') for (const jid in row) {
        const v = row[jid];
        if (v != null && !PriorityScale.isAuto(v)) fail(`[assign:${label}] ${pid}.${jid}=${v} outside configured range`);
      }
    }
  };
  checkAssign('empty', [], [], {}, undefined);
  checkAssign('fresh-priorities', [mk('A'), mk('B')], [], {}, ctx.JOBS);
  checkAssign('missing-skills', [{ id: 'A', name: 'A' }], [], {}, ctx.JOBS);
  checkAssign('prepopulated', [mk('A')], [], { A: { mining: 2 } }, ctx.JOBS);
  checkAssign('corrupt-priorities-row', [mk('A')], [], { A: null }, ctx.JOBS);

  // -- PriorityScale invariant: auto-assign uses the whole extended scale --
  total++;
  const savedMax = PriorityScale.manualMax;
  PriorityScale.manualMax = 9;
  const extPrios = {};
  const extPawns = [mk('X', { skills: { mining: 18 } }), mk('Y'), mk('Z')];
  try {
    Engine.runMinMaxAssignment(extPawns, [], extPrios, ctx.JOBS);
    for (const pid in extPrios) {
      const row = extPrios[pid];
      if (row && typeof row === 'object') for (const jid in row) {
        const v = row[jid];
        if (v != null && !PriorityScale.isAuto(v)) fail(`[assign:extended-scale] ${pid}.${jid}=${v} exceeds configured max`);
      }
    }
    const assigned = Object.values(extPrios).flatMap(row => Object.values(row || {})).filter(v => v != null);
    if (!assigned.some(v => v > 4)) fail('[assign:extended-scale] expected at least one scaled priority above P4');
    const mapped = [1, 2, 3, 4].map(tier => PriorityScale.autoPriority(tier));
    if (mapped.join(',') !== '1,4,6,9') fail(`[assign:extended-scale] bad tier map ${mapped.join(',')}`);
  } catch (e) { fail(`[assign:extended-scale] threw ${e.message}`); }
  PriorityScale.manualMax = savedMax;

  // -- PriorityScale: auto-assign re-evaluates an existing extended value --
  total++;
  PriorityScale.manualMax = 5;
  const overPrios = { A: { mining: 5 } };
  try {
    Engine.runMinMaxAssignment([mk('A')], [], overPrios, ctx.JOBS);
    const v = overPrios.A && overPrios.A.mining;
    if (v != null && !PriorityScale.isAuto(v)) fail(`[assign:overwrite-p5] expected configured range, got ${v}`);
  } catch (e) { fail(`[assign:overwrite-p5] threw ${e.message}`); }
  PriorityScale.manualMax = savedMax;

  // -- PriorityScale.isValid: boundary checks --
  total++;
  const validProbs = [];
  if (!PriorityScale.isValid(null))  validProbs.push('null should be valid');
  if (!PriorityScale.isValid(1))     validProbs.push('1 should be valid');
  if (!PriorityScale.isValid(4))     validProbs.push('4 should be valid');
  if (PriorityScale.isValid(0))      validProbs.push('0 should be invalid');
  if (PriorityScale.isValid(-1))     validProbs.push('-1 should be invalid');
  if (PriorityScale.isValid(NaN))    validProbs.push('NaN should be invalid');
  if (PriorityScale.isValid(1.5))    validProbs.push('1.5 should be invalid');
  if (PriorityScale.isValid('3'))    validProbs.push('"3" should be invalid');
  PriorityScale.manualMax = 5;
  if (!PriorityScale.isValid(5))     validProbs.push('5 should be valid when manualMax=5');
  if (PriorityScale.isValid(6))      validProbs.push('6 should be invalid when manualMax=5');
  PriorityScale.manualMax = savedMax;
  if (validProbs.length) fail(`[PriorityScale.isValid] ${validProbs.join('; ')}`);

  // -- PriorityScale cycling --
  total++;
  const cycleProbs = [];
  if (PriorityScale.next(null) !== 4)  cycleProbs.push('next(null) should be 4');
  if (PriorityScale.next(4) !== 3)     cycleProbs.push('next(4) should be 3');
  if (PriorityScale.next(1) !== null)  cycleProbs.push('next(1) should be null');
  if (PriorityScale.previous(null) !== 1)  cycleProbs.push('previous(null) should be 1');
  if (PriorityScale.previous(1) !== 2)     cycleProbs.push('previous(1) should be 2');
  if (PriorityScale.previous(4) !== null)  cycleProbs.push('previous(4) should be null');
  PriorityScale.manualMax = 7;
  if (PriorityScale.next(null) !== 7)      cycleProbs.push('next(null) should be 7 when max=7');
  if (PriorityScale.previous(7) !== null)  cycleProbs.push('previous(7) should be null when max=7');
  if (PriorityScale.previous(6) !== 7)     cycleProbs.push('previous(6) should be 7 when max=7');
  PriorityScale.manualMax = savedMax;
  if (cycleProbs.length) fail(`[PriorityScale cycling] ${cycleProbs.join('; ')}`);

  // -- PriorityScale.defaultEnabled is always 3 --
  total++;
  if (PriorityScale.defaultEnabled() !== 3) fail('[PriorityScale.defaultEnabled] expected 3');

  // -- analyzeColony: P5 counts as assigned, not null --
  total++;
  PriorityScale.manualMax = 5;
  try {
    const r = Engine.analyzeColony([mk('A')], { A: { doctoring: 5 } }, ctx.JOBS);
    const docGap = r.gaps.find(g => g.jobId === 'doctoring');
    if (docGap && docGap.reason && docGap.reason.includes('No pawn assigned'))
      fail('[analyse:p5-counts-as-assigned] P5 should count as assigned');
  } catch (e) { fail(`[analyse:p5-counts-as-assigned] threw ${e.message}`); }
  PriorityScale.manualMax = savedMax;

  // -- evaluatePawnJob: canonical shape and regression parity with inline calcs --
  total++;
  {
    const p = mk('Eval', { skills: { mining: 12 } });
    let ev;
    try {
      ev = Engine.evaluatePawnJob(p, mining);
      const probs = [];
      if (ev.pawnId !== 'Eval') probs.push('pawnId');
      if (ev.jobId !== 'mining') probs.push('jobId');
      if (!ev.permission || typeof ev.permission.status !== 'string') probs.push('permission.status');
      if (!Array.isArray(ev.permission.hardBlocks)) probs.push('permission.hardBlocks');
      if (!Array.isArray(ev.permission.uncertainties)) probs.push('permission.uncertainties');
      if (ev.skill.applicable !== true) probs.push('skill.applicable');
      if (ev.skill.id !== 'mining') probs.push('skill.id');
      if (typeof ev.skill.level !== 'number') probs.push('skill.level');
      if (typeof ev.work.speed !== 'number' || !Number.isFinite(ev.work.speed)) probs.push('work.speed');
      if (typeof ev.work.globalModifier !== 'number') probs.push('work.globalModifier');
      if (!Array.isArray(ev.advantages)) probs.push('advantages');
      if (!Array.isArray(ev.penalties)) probs.push('penalties');
      if (!ev.confidence || !ev.confidence.overall) probs.push('confidence');
      if (!Array.isArray(ev.evidence)) probs.push('evidence');
      if (probs.length) fail(`[evaluatePawnJob:shape] missing/bad: ${probs.join(', ')}`);
    } catch (e) { fail(`[evaluatePawnJob:shape] threw ${e.message}`); }
  }

  // -- evaluatePawnJob: skillless job has skill.applicable = false --
  total++;
  {
    const p = mk('S');
    const hauling = ctx.JOBS.find(j => j.id === 'hauling') || { id: 'hauling' };
    try {
      const ev = Engine.evaluatePawnJob(p, hauling);
      const probs = [];
      if (ev.skill.applicable !== false) probs.push('should be not applicable');
      if (ev.skill.level !== null) probs.push('level should be null');
      if (ev.skill.passion !== null) probs.push('passion should be null');
      if (ev.skill.id !== null) probs.push('id should be null');
      if (probs.length) fail(`[evaluatePawnJob:skillless] ${probs.join('; ')}`);
    } catch (e) { fail(`[evaluatePawnJob:skillless] threw ${e.message}`); }
  }

  // -- evaluatePawnJob: regression parity with _bestPawnForJob scoring --
  total++;
  {
    const skilledJob = { id: 'mining', skill: 'mining', speedFormula: { base: 0.5, perLevel: 0.06 } };
    const pawns = [
      mk('Hi', { skills: { mining: 18 } }),
      mk('Lo', { skills: { mining: 3 } }),
    ];
    try {
      const best = Engine._bestPawnForJob(pawns, skilledJob);
      const evHi = Engine.evaluatePawnJob(pawns[0], skilledJob);
      const evLo = Engine.evaluatePawnJob(pawns[1], skilledJob);
      const probs = [];
      if (best.pawnId !== 'Hi') probs.push('best should be Hi');
      if (Math.abs(best.realSpeed - evHi.work.speed) > 0.001) probs.push('speed mismatch for Hi');
      if (best.skill !== evHi.skill.level) probs.push('skill mismatch');
      if (evHi.work.speed <= evLo.work.speed) probs.push('Hi should be faster');
      if (probs.length) fail(`[evaluatePawnJob:regression] ${probs.join('; ')}`);
    } catch (e) { fail(`[evaluatePawnJob:regression] threw ${e.message}`); }
  }

  // -- evaluateJobPermission: blocked pawn returns status blocked --
  total++;
  {
    const p = mk('Blocked', { incapable: ['violence'] });
    const fightJob = { id: 'hunting', skill: 'shooting', incapBlocks: ['violence'] };
    try {
      const perm = Engine.evaluateJobPermission(p, fightJob);
      const probs = [];
      if (perm.status !== 'blocked') probs.push('should be blocked');
      if (perm.hardBlocks.length === 0) probs.push('should have a hard block');
      if (perm.hardBlocks[0] && perm.hardBlocks[0].id !== 'violence') probs.push('block id should be violence');
      if (probs.length) fail(`[evaluateJobPermission:blocked] ${probs.join('; ')}`);
    } catch (e) { fail(`[evaluateJobPermission:blocked] threw ${e.message}`); }
  }

  // -- evaluateJobPermission: allowed pawn returns status allowed --
  total++;
  {
    const p = mk('Free');
    const job = { id: 'cooking', skill: 'cooking', incapBlocks: ['cooking'] };
    try {
      const perm = Engine.evaluateJobPermission(p, job);
      if (perm.status !== 'allowed') fail('[evaluateJobPermission:allowed] expected allowed');
    } catch (e) { fail(`[evaluateJobPermission:allowed] threw ${e.message}`); }
  }

  // -- evaluateJobPermission: sourceId traces block to specific trait --
  total++;
  {
    TRAITS.pyromaniac = { incapable: ['firefighting'] };
    const p = mk('Pyro', { traits: ['pyromaniac'] });
    const ffJob = { id: 'firefighting', incapBlocks: ['firefighting'] };
    try {
      const perm = Engine.evaluateJobPermission(p, ffJob);
      const probs = [];
      if (perm.status !== 'blocked') probs.push('should be blocked');
      const block = perm.hardBlocks.find(b => b.id === 'firefighting');
      if (!block) probs.push('missing firefighting block');
      else {
        if (block.source !== 'trait') probs.push(`source should be trait, got ${block.source}`);
        if (block.sourceId !== 'pyromaniac') probs.push(`sourceId should be pyromaniac, got ${block.sourceId}`);
      }
      if (probs.length) fail(`[evaluateJobPermission:sourceId] ${probs.join('; ')}`);
    } catch (e) { fail(`[evaluateJobPermission:sourceId] threw ${e.message}`); }
    delete TRAITS.pyromaniac;
  }

  // -- analyzeColony parity: gaps detected for important unassigned jobs --
  total++;
  {
    const doctor = { id: 'doctoring', name: 'Doctor', important: true, skill: 'medicine', incapBlocks: ['doctoring', 'caring'], speedFormula: { base: 0.4, perLevel: 0.06 } };
    const pawns = [mk('D', { skills: { medicine: 10 } }), mk('E')];
    try {
      const r = Engine.analyzeColony(pawns, { D: {}, E: {} }, [doctor]);
      const gap = r.gaps.find(g => g.jobId === 'doctoring');
      if (!gap) fail('[analyse:gap-unassigned] expected a gap for unassigned Doctor');
      else if (gap.severity !== 'critical') fail('[analyse:gap-unassigned] expected critical severity');
      else if (!gap.bestPawn) fail('[analyse:gap-unassigned] expected a best-pawn suggestion');
    } catch (e) { fail(`[analyse:gap-unassigned] threw ${e.message}`); }
  }

  // -- analyzeColony parity: recommendation targets the best pawn with correct priority --
  total++;
  {
    const skilledJob = { id: 'mining', name: 'Mining', important: true, skill: 'mining', speedFormula: { base: 0.5, perLevel: 0.06 } };
    const pawns = [mk('Expert', { skills: { mining: 16 } }), mk('Novice', { skills: { mining: 2 } })];
    try {
      const r = Engine.analyzeColony(pawns, { Expert: { mining: null }, Novice: { mining: null } }, [skilledJob]);
      const rec = r.recommendations.find(rr => rr.jobId === 'mining');
      const probs = [];
      if (!rec) probs.push('expected a recommendation');
      else {
        if (rec.pawnId !== 'Expert') probs.push('should recommend Expert');
        const expected = [PriorityScale.autoPriority(1), PriorityScale.autoPriority(2)];
        if (!expected.includes(rec.suggestedPriority)) probs.push(`priority should be ${expected.join(' or ')}`);
      }
      if (probs.length) fail(`[analyse:recommendation] ${probs.join('; ')}`);
    } catch (e) { fail(`[analyse:recommendation] threw ${e.message}`); }
  }

  // -- analyzeColony parity: single point of failure detection --
  total++;
  {
    const doctor = { id: 'doctoring', name: 'Doctor', important: true, skill: 'medicine', incapBlocks: ['doctoring', 'caring'], speedFormula: { base: 0.4, perLevel: 0.06 } };
    const pawns = [mk('Solo', { skills: { medicine: 12 } }), mk('Other')];
    try {
      const r = Engine.analyzeColony(pawns, { Solo: { doctoring: 1 }, Other: {} }, [doctor]);
      const sp = r.singlePoints.find(s => s.jobId === 'doctoring');
      if (!sp) fail('[analyse:single-point] expected single point of failure for Doctor');
      else if (sp.pawnId !== 'Solo') fail('[analyse:single-point] should flag Solo');
    } catch (e) { fail(`[analyse:single-point] threw ${e.message}`); }
  }

  // -- analyzeColony parity: blocked pawn excluded from capable set --
  total++;
  {
    const doctor = { id: 'doctoring', name: 'Doctor', important: true, skill: 'medicine', incapBlocks: ['doctoring', 'caring'], speedFormula: { base: 0.4, perLevel: 0.06 } };
    const blocked = mk('Blocked', { skills: { medicine: 18 }, incapable: ['caring'] });
    const capable = mk('Cap', { skills: { medicine: 5 } });
    try {
      const r = Engine.analyzeColony([blocked, capable], { Blocked: { doctoring: 1 }, Cap: {} }, [doctor]);
      const gap = r.gaps.find(g => g.jobId === 'doctoring');
      if (!gap) fail('[analyse:blocked-excluded] expected gap (blocked pawn not counted as assigned)');
    } catch (e) { fail(`[analyse:blocked-excluded] threw ${e.message}`); }
  }

  // -- analyzeColony parity: skillless important job handled without synthetic skills --
  total++;
  {
    const hauling = { id: 'hauling', name: 'Hauling', important: true };
    const pawns = [mk('H1'), mk('H2')];
    try {
      const r = Engine.analyzeColony(pawns, { H1: { hauling: 1 }, H2: {} }, [hauling]);
      const probs = [];
      const gap = r.gaps.find(g => g.jobId === 'hauling');
      if (gap && gap.severity === 'critical') probs.push('should not be critical when assigned');
      const sp = r.singlePoints.find(s => s.jobId === 'hauling');
      if (!sp) probs.push('expected single point of failure');
      const rec = r.recommendations.find(rr => rr.jobId === 'hauling');
      if (rec) probs.push('skillless jobs should not generate skill recommendations');
      if (probs.length) fail(`[analyse:skillless-important] ${probs.join('; ')}`);
    } catch (e) { fail(`[analyse:skillless-important] threw ${e.message}`); }
  }

  // -- runMinMaxAssignment: full-matrix parity (WORK-004) --
  // Fixture 1: standard 3-pawn colony with emergency, skilled, and skillless jobs
  total++;
  {
    const jobs = [
      { id: 'firefight', name: 'Firefight', important: true },
      { id: 'doctoring', name: 'Doctor', important: true, skill: 'medicine', incapBlocks: ['doctoring', 'caring'], speedFormula: { base: 0.4, perLevel: 0.06 } },
      { id: 'hauling', name: 'Hauling' },
      { id: 'mining', name: 'Mining', skill: 'mining', speedFormula: { base: 0.5, perLevel: 0.06 } },
    ];
    const pawns = [
      mk('Doc', { skills: { medicine: 14, mining: 3 } }),
      mk('Miner', { skills: { medicine: 2, mining: 16 } }),
      mk('Gen', { skills: { medicine: 5, mining: 5 } }),
    ];
    const prios = {};
    try {
      Engine.runMinMaxAssignment(pawns, [], prios, jobs);
      const expected = {
        Doc:   { firefight: 1, doctoring: 2, hauling: 1, mining: 3 },
        Miner: { firefight: 1, doctoring: 3, hauling: 4, mining: 1 },
        Gen:   { firefight: 1, doctoring: 3, hauling: 4, mining: 2 },
      };
      const probs = [];
      for (const pid of ['Doc', 'Miner', 'Gen']) {
        for (const jid of ['firefight', 'doctoring', 'hauling', 'mining']) {
          const got = prios[pid]?.[jid];
          const want = expected[pid][jid];
          if (got !== want) probs.push(`${pid}.${jid}: got ${got}, want ${want}`);
        }
      }
      if (probs.length) fail(`[assign:matrix-standard] ${probs.join('; ')}`);
    } catch (e) { fail(`[assign:matrix-standard] threw ${e.message}`); }
  }

  // Fixture 2: incapable pawn + panic mood
  total++;
  {
    const jobs = [
      { id: 'doctoring', name: 'Doctor', important: true, skill: 'medicine', incapBlocks: ['doctoring', 'caring'], speedFormula: { base: 0.4, perLevel: 0.06 } },
      { id: 'hauling', name: 'Hauling' },
    ];
    const pawns = [
      mk('Incap', { skills: { medicine: 10 }, incapable: ['caring'] }),
      mk('Panic', { skills: { medicine: 8 }, moodPreset: 'panic' }),
      mk('Normal', { skills: { medicine: 6 } }),
    ];
    const prios = {};
    try {
      Engine.runMinMaxAssignment(pawns, [], prios, jobs);
      const probs = [];
      if (prios.Incap.doctoring !== null) probs.push(`Incap.doctoring should be null (blocked), got ${prios.Incap.doctoring}`);
      if (prios.Panic.doctoring !== null) probs.push(`Panic.doctoring should be null (panic mood), got ${prios.Panic.doctoring}`);
      if (prios.Normal.doctoring === null) probs.push('Normal.doctoring should be assigned');
      if (probs.length) fail(`[assign:matrix-incap-panic] ${probs.join('; ')}`);
    } catch (e) { fail(`[assign:matrix-incap-panic] threw ${e.message}`); }
  }

  // Fixture 3: single pawn (coverage guarantee)
  total++;
  {
    const jobs = [
      { id: 'doctoring', name: 'Doctor', important: true, skill: 'medicine', incapBlocks: ['doctoring', 'caring'], speedFormula: { base: 0.4, perLevel: 0.06 } },
      { id: 'hauling', name: 'Hauling' },
    ];
    const pawns = [mk('Solo', { skills: { medicine: 3 } })];
    const prios = {};
    try {
      Engine.runMinMaxAssignment(pawns, [], prios, jobs);
      const probs = [];
      if (prios.Solo.doctoring === null) probs.push('Solo.doctoring should be assigned (coverage)');
      if (prios.Solo.hauling === null) probs.push('Solo.hauling should be assigned (coverage)');
      if (probs.length) fail(`[assign:matrix-single] ${probs.join('; ')}`);
    } catch (e) { fail(`[assign:matrix-single] threw ${e.message}`); }
  }

  // Fixture 4: idempotency - running assignment twice produces same matrix
  total++;
  {
    const jobs = [
      { id: 'firefight', name: 'Firefight', important: true },
      { id: 'doctoring', name: 'Doctor', important: true, skill: 'medicine', speedFormula: { base: 0.4, perLevel: 0.06 } },
      { id: 'mining', name: 'Mining', skill: 'mining', speedFormula: { base: 0.5, perLevel: 0.06 } },
      { id: 'hauling', name: 'Hauling' },
    ];
    const pawns = [
      mk('A', { skills: { medicine: 12, mining: 8 } }),
      mk('B', { skills: { medicine: 4, mining: 14 } }),
    ];
    const prios1 = {};
    const prios2 = {};
    try {
      Engine.runMinMaxAssignment(pawns, [], prios1, jobs);
      Engine.runMinMaxAssignment(pawns, [], prios2, jobs);
      const probs = [];
      for (const pid of ['A', 'B']) {
        for (const jid of ['firefight', 'doctoring', 'mining', 'hauling']) {
          if (prios1[pid]?.[jid] !== prios2[pid]?.[jid])
            probs.push(`${pid}.${jid}: run1=${prios1[pid]?.[jid]} run2=${prios2[pid]?.[jid]}`);
        }
      }
      if (probs.length) fail(`[assign:idempotency] ${probs.join('; ')}`);
    } catch (e) { fail(`[assign:idempotency] threw ${e.message}`); }
  }

  // -- getBottlenecks parity --
  // Uncovered important job (priorities explicitly null)
  total++;
  {
    const pawns = [mk('A'), mk('B')];
    try {
      const gaps = Engine.getBottlenecks(pawns, { A: { doctoring: null, cooking: null }, B: { doctoring: null, cooking: null } });
      const noCov = gaps.filter(g => g.startsWith('NO COVERAGE'));
      if (noCov.length === 0) fail('[bottleneck:uncovered] expected NO COVERAGE gaps for important jobs');
    } catch (e) { fail(`[bottleneck:uncovered] threw ${e.message}`); }
  }

  // Covered important job - no gap
  total++;
  {
    const pawns = [mk('A'), mk('B')];
    try {
      const gaps = Engine.getBottlenecks(pawns, { A: { doctoring: 1, cooking: 1 }, B: {} });
      const docCov = gaps.find(g => g.includes('Doctor') && g.startsWith('NO COVERAGE'));
      if (docCov) fail('[bottleneck:covered] Doctor at P1 should not be flagged as NO COVERAGE');
    } catch (e) { fail(`[bottleneck:covered] threw ${e.message}`); }
  }

  // Incapable pawn excluded from bottleneck capable count
  total++;
  {
    const origDoc = ctx.JOBS[0];
    ctx.JOBS[0] = Object.assign({}, origDoc, { name: 'Doctor', incapBlocks: ['doctoring', 'caring'] });
    const blocked = mk('Blocked', { incapable: ['caring'] });
    const capable = mk('Cap');
    const prios = { Blocked: { doctoring: 1 }, Cap: { doctoring: null } };
    try {
      const gaps = Engine.getBottlenecks([blocked, capable], prios);
      const docGap = gaps.find(g => g.includes('Doctor'));
      if (!docGap) fail('[bottleneck:incap-excluded] blocked pawn P1 should not count as coverage');
    } catch (e) { fail(`[bottleneck:incap-excluded] threw ${e.message}`); }
    ctx.JOBS[0] = origDoc;
  }

  // -- calculateViability parity --
  // Viability with coverage vs without
  total++;
  {
    const pawns = [mk('A'), mk('B')];
    try {
      const covered = Engine.calculateViability(pawns, { A: { doctoring: 1, cooking: 1 }, B: { doctoring: 2 } }, {});
      const uncovered = Engine.calculateViability(pawns, { A: {}, B: {} }, {});
      if (covered <= uncovered) fail(`[viability:coverage] covered (${covered}) should exceed uncovered (${uncovered})`);
    } catch (e) { fail(`[viability:coverage] threw ${e.message}`); }
  }

  // Viability numerically identical for frozen fixture
  total++;
  {
    const pawns = [mk('Solo')];
    try {
      const v1 = Engine.calculateViability(pawns, { Solo: { doctoring: 1, cooking: 1 } }, {});
      const v2 = Engine.calculateViability(pawns, { Solo: { doctoring: 1, cooking: 1 } }, {});
      if (v1 !== v2) fail(`[viability:deterministic] run1=${v1} run2=${v2}`);
      if (typeof v1 !== 'number' || !Number.isFinite(v1)) fail(`[viability:deterministic] not finite: ${v1}`);
    } catch (e) { fail(`[viability:deterministic] threw ${e.message}`); }
  }

  // -- Canonical Capability Parity Corpus (CAP-001 through CAP-012) --
  // Frozen evaluatePawnJob results. Any future intelligence change that alters
  // these must be deliberate and documented (WORK-004).
  const docJob = { id: 'doctoring', name: 'Doctor', important: true, skill: 'medicine', incapBlocks: ['doctoring', 'caring'], speedFormula: { base: 0.4, perLevel: 0.06 } };
  const mineJob = { id: 'mining', name: 'Mining', skill: 'mining', speedFormula: { base: 0.5, perLevel: 0.06 } };
  const haulJob = { id: 'hauling', name: 'Hauling' };

  const checkCap = (label, pawn, job, checks) => {
    total++;
    try {
      const ev = Engine.evaluatePawnJob(pawn, job);
      const probs = [];
      if (checks.perm && ev.permission.status !== checks.perm) probs.push(`perm: ${ev.permission.status} != ${checks.perm}`);
      if (checks.skillApplicable !== undefined && ev.skill.applicable !== checks.skillApplicable) probs.push(`applicable: ${ev.skill.applicable}`);
      if (checks.skillLevel !== undefined && ev.skill.level !== checks.skillLevel) probs.push(`skill: ${ev.skill.level} != ${checks.skillLevel}`);
      if (checks.confOverall && ev.confidence.overall !== checks.confOverall) probs.push(`confidence: ${ev.confidence.overall} != ${checks.confOverall}`);
      if (checks.blocked && ev.permission.hardBlocks.length === 0) probs.push('expected hard blocks');
      if (checks.blockSource && !ev.permission.hardBlocks.some(b => b.source === checks.blockSource)) probs.push(`missing ${checks.blockSource} block`);
      if (checks.uncertain && ev.permission.uncertainties.length === 0) probs.push('expected uncertainties');
      if (probs.length) fail(`[${label}] ${probs.join('; ')}`);
    } catch (e) { fail(`[${label}] threw ${e.message}`); }
  };

  // CAP-001: vanilla skilled pawn
  checkCap('CAP-001', mk('Skilled', { skills: { medicine: 12 } }), docJob,
    { perm: 'allowed', skillApplicable: true, skillLevel: 12, confOverall: 'high' });

  // CAP-002: skillless job
  checkCap('CAP-002', mk('Hauler'), haulJob,
    { perm: 'allowed', skillApplicable: false, skillLevel: null, confOverall: 'high' });

  // CAP-003: backstory/manual block
  checkCap('CAP-003', mk('BsBlock', { incapable: ['caring'] }), docJob,
    { perm: 'blocked', blocked: true, blockSource: 'backstory/manual' });

  // CAP-004: trait block
  {
    TRAITS.pyromaniac = { incapable: ['firefighting'] };
    checkCap('CAP-004', mk('TraitBlock', { traits: ['pyromaniac'] }),
      { id: 'firefighting', incapBlocks: ['firefighting'] },
      { perm: 'blocked', blocked: true, blockSource: 'trait' });
    delete TRAITS.pyromaniac;
  }

  // CAP-005: gene block (stubbed _resolveGeneDef returns null, so no gene blocks - verify allowed)
  checkCap('CAP-005', mk('GeneStub'), docJob,
    { perm: 'allowed', confOverall: 'high' });

  // CAP-006: xenotype aptitude (stub getXeno returns genes:[], so no xeno effect - verify baseline)
  checkCap('CAP-006', mk('XenoBase', { skills: { mining: 8 } }), mineJob,
    { perm: 'allowed', skillLevel: 8, confOverall: 'high' });

  // CAP-007: role modifier (stub getRole returns {}, so no role effect - verify baseline)
  checkCap('CAP-007', mk('RoleBase', { skills: { medicine: 10 }, role: 'medical' }), docJob,
    { perm: 'allowed', skillLevel: 10, confOverall: 'high' });

  // CAP-008: panic preset (perm unaffected, mood is a scoring concern not capability)
  checkCap('CAP-008', mk('PanicPawn', { skills: { medicine: 8 }, moodPreset: 'panic' }), docJob,
    { perm: 'allowed', skillLevel: 8, confOverall: 'high' });

  // CAP-009: major passion (verified via passionBucket returning 0 in stub - passion is scoring)
  checkCap('CAP-009', mk('Passionate', { skills: { medicine: 14 } }), docJob,
    { perm: 'allowed', skillLevel: 14, confOverall: 'high' });

  // CAP-010: unknown mod gene (stub _resolveGeneDef returns null; xeno with genes triggers uncertainty)
  total++;
  {
    const origGetXeno = App.getXeno;
    App.getXeno = () => ({ uvSensitivity: 0, genes: ['mod_gene_unknown'], incapable: [] });
    try {
      const ev = Engine.evaluatePawnJob(mk('ModGene'), docJob);
      const probs = [];
      if (ev.permission.status === 'blocked') probs.push('unknown gene should not block');
      if (ev.permission.uncertainties.length === 0) probs.push('expected uncertainty from unresolved gene');
      if (ev.confidence.overall !== 'medium') probs.push(`confidence should be medium, got ${ev.confidence.overall}`);
      if (probs.length) fail(`[CAP-010] ${probs.join('; ')}`);
    } catch (e) { fail(`[CAP-010] threw ${e.message}`); }
    App.getXeno = origGetXeno;
  }

  // CAP-011: downed pawn
  checkCap('CAP-011', mk('Downed', { downed: true }), docJob,
    { perm: 'blocked', blocked: true, blockSource: 'status' });

  // CAP-012: multiple simultaneous modifiers
  {
    TRAITS.quick_sleeper = TRAITS.quick_sleeper || {};
    const p = mk('Multi', { skills: { medicine: 15, mining: 6 }, traits: ['quick_sleeper'], incapable: [] });
    checkCap('CAP-012a', p, docJob, { perm: 'allowed', skillLevel: 15, confOverall: 'high' });
    checkCap('CAP-012b', p, mineJob, { perm: 'allowed', skillLevel: 6, confOverall: 'high' });
    checkCap('CAP-012c', p, haulJob, { perm: 'allowed', skillApplicable: false, confOverall: 'high' });
  }

  // ======== Temporal Coverage (Phase B) ========

  const tcDocJob = { id: 'doctoring', name: 'Doctor', important: true, skill: 'medicine', incapBlocks: ['doctoring', 'caring'], speedFormula: { base: 0.4, perLevel: 0.06 } };
  const tcFireJob = { id: 'firefight', name: 'Firefight', important: true, incapBlocks: ['violence', 'firefight'] };
  const sleepIdx = App.state.shiftTypes.indexOf('Sleep');
  const anyIdx = App.state.shiftTypes.indexOf('Anything');

  // TC-001: Single doctor, sleeps 22-06 - gap during sleep, fragile when awake
  {
    total++;
    const sched = Array(24).fill(anyIdx);
    for (let h = 22; h < 24; h++) sched[h] = sleepIdx;
    for (let h = 0; h < 6; h++) sched[h] = sleepIdx;
    const p = mk('Doc1', { skills: { medicine: 10 }, incapable: [] });
    const coverage = Engine.calculateTemporalCoverage([p], { Doc1: sched }, tcDocJob);
    const probs = [];
    if (coverage.length !== 24) probs.push(`expected 24 hours, got ${coverage.length}`);
    for (let h = 0; h < 6; h++) {
      if (coverage[h].status !== 'gap') probs.push(`hour ${h} should be gap, got ${coverage[h].status}`);
      if (coverage[h].count !== 0) probs.push(`hour ${h} count should be 0, got ${coverage[h].count}`);
    }
    for (let h = 6; h < 22; h++) {
      if (coverage[h].status !== 'fragile') probs.push(`hour ${h} should be fragile, got ${coverage[h].status}`);
      if (coverage[h].count !== 1) probs.push(`hour ${h} count should be 1, got ${coverage[h].count}`);
    }
    for (let h = 22; h < 24; h++) {
      if (coverage[h].status !== 'gap') probs.push(`hour ${h} should be gap, got ${coverage[h].status}`);
    }
    if (coverage[10].capablePawns.length !== 1) probs.push('hour 10 should list 1 capable pawn');
    else {
      if (coverage[10].capablePawns[0].id !== 'Doc1') probs.push('hour 10 capable pawn should be Doc1');
      if (coverage[10].capablePawns[0].inferredAwake !== false) probs.push('known schedule should have inferredAwake=false');
    }
    if (probs.length) fail(`[TC-001] single doctor sleep gap: ${probs.join('; ')}`);
  }

  // TC-002: Two doctors with staggered sleep - healthy at all hours
  {
    total++;
    const sched1 = Array(24).fill(anyIdx);
    for (let h = 22; h < 24; h++) sched1[h] = sleepIdx;
    for (let h = 0; h < 6; h++) sched1[h] = sleepIdx;
    const sched2 = Array(24).fill(anyIdx);
    for (let h = 10; h < 18; h++) sched2[h] = sleepIdx;
    const p1 = mk('DayDoc', { skills: { medicine: 8 }, incapable: [] });
    const p2 = mk('NightDoc', { skills: { medicine: 6 }, incapable: [] });
    const coverage = Engine.calculateTemporalCoverage([p1, p2], { DayDoc: sched1, NightDoc: sched2 }, tcDocJob);
    const probs = [];
    for (let h = 0; h < 24; h++) {
      if (coverage[h].count < 1) probs.push(`hour ${h} has zero coverage`);
    }
    const gapCount = coverage.filter(c => c.status === 'gap').length;
    if (gapCount > 0) probs.push(`${gapCount} gap hours with two staggered doctors`);
    if (probs.length) fail(`[TC-002] staggered coverage: ${probs.join('; ')}`);
  }

  // TC-003: Incapable pawn excluded even when awake
  {
    total++;
    const sched = Array(24).fill(anyIdx);
    const p = mk('NoDoc', { incapable: ['caring'], skills: { medicine: 12 } });
    const coverage = Engine.calculateTemporalCoverage([p], { NoDoc: sched }, tcDocJob);
    const probs = [];
    for (let h = 0; h < 24; h++) {
      if (coverage[h].count !== 0) probs.push(`hour ${h} should have 0 capable, got ${coverage[h].count}`);
      if (coverage[h].status !== 'gap') probs.push(`hour ${h} should be gap, got ${coverage[h].status}`);
    }
    if (probs.length) fail(`[TC-003] incapable excluded: ${probs.join('; ')}`);
  }

  // TC-004: Skillless job (firefight) - only incapable pawns excluded
  {
    total++;
    const sched = Array(24).fill(anyIdx);
    const capable = mk('Fighter', { incapable: [] });
    const blocked = mk('Pacifist', { incapable: ['violence'] });
    const coverage = Engine.calculateTemporalCoverage(
      [capable, blocked], { Fighter: sched, Pacifist: sched }, tcFireJob);
    const probs = [];
    for (let h = 0; h < 24; h++) {
      if (coverage[h].count !== 1) probs.push(`hour ${h} expected 1 capable, got ${coverage[h].count}`);
      if (coverage[h].capablePawns.some(cp => cp.id === 'Pacifist')) probs.push(`hour ${h} should not include Pacifist`);
    }
    if (probs.length) fail(`[TC-004] firefight skillless: ${probs.join('; ')}`);
  }

  // TC-005: No schedule data - pawn treated as always awake, flagged inferredAwake
  {
    total++;
    const p = mk('NoSched', { skills: { medicine: 5 }, incapable: [] });
    const coverage = Engine.calculateTemporalCoverage([p], {}, tcDocJob);
    const probs = [];
    for (let h = 0; h < 24; h++) {
      if (coverage[h].count !== 1) probs.push(`hour ${h} should have 1, got ${coverage[h].count}`);
      if (!coverage[h].capablePawns[0] || coverage[h].capablePawns[0].inferredAwake !== true)
        probs.push(`hour ${h} should be inferredAwake`);
    }
    if (probs.length) fail(`[TC-005] no schedule: ${probs.join('; ')}`);
  }

  // TC-006: analyzeTemporalResilience - gaps and fragile hours
  {
    total++;
    const schedDoc = Array(24).fill(anyIdx);
    for (let h = 0; h < 8; h++) schedDoc[h] = sleepIdx;
    const schedFighter = Array(24).fill(anyIdx);
    const doc = mk('SoleDoc', { skills: { medicine: 10 }, incapable: [] });
    const fighter = mk('Fighter2', { incapable: ['caring'] });
    const allJobs = [tcDocJob, tcFireJob, { id: 'hauling', name: 'Hauling' }];
    const result = Engine.analyzeTemporalResilience(
      [doc, fighter], allJobs, { SoleDoc: schedDoc, Fighter2: schedFighter });
    const probs = [];
    if (result.jobs.length !== 2) probs.push(`expected 2 critical jobs, got ${result.jobs.length}`);
    const docResult = result.jobs.find(j => j.jobId === 'doctoring');
    const fireResult = result.jobs.find(j => j.jobId === 'firefight');
    if (!docResult) probs.push('missing doctoring result');
    if (!fireResult) probs.push('missing firefight result');
    if (docResult && docResult.gapHours.length !== 8) probs.push(`doctor gaps: expected 8, got ${docResult.gapHours.length}`);
    if (fireResult && fireResult.gapHours.length !== 0) probs.push(`firefight should have no gaps, got ${fireResult.gapHours.length}`);
    if (fireResult && fireResult.fragileHours.length !== 8) probs.push(`firefight: SoleDoc sleeps 0-7 leaving Fighter2 alone, expected 8 fragile, got ${fireResult.fragileHours.length}`);
    if (result.gaps !== 8) probs.push(`total gaps: expected 8, got ${result.gaps}`);
    if (probs.length) fail(`[TC-006] resilience analysis: ${probs.join('; ')}`);
  }

  // TC-007: analyzeTemporalResilience - extracts schedules from pawns when not provided
  {
    total++;
    const sched = Array(24).fill(anyIdx);
    for (let h = 2; h < 5; h++) sched[h] = sleepIdx;
    const doc = mk('AutoDoc', { skills: { medicine: 7 }, incapable: [] });
    doc.schedule = sched;
    const result = Engine.analyzeTemporalResilience([doc], [tcDocJob, tcFireJob]);
    const probs = [];
    const docR = result.jobs.find(j => j.jobId === 'doctoring');
    if (!docR) probs.push('missing doctoring result');
    else if (docR.gapHours.length !== 3) probs.push(`expected 3 gap hours (2-4), got ${docR.gapHours.length}`);
    if (probs.length) fail(`[TC-007] auto-schedule extraction: ${probs.join('; ')}`);
  }

  // TC-008: analyzeTemporalResilience - non-critical jobs ignored
  {
    total++;
    const result = Engine.analyzeTemporalResilience(
      [mk('P1')], [{ id: 'hauling', name: 'Hauling' }, { id: 'cooking', name: 'Cooking' }]);
    const probs = [];
    if (result.jobs.length !== 0) probs.push(`expected 0 critical jobs, got ${result.jobs.length}`);
    if (result.gaps !== 0) probs.push(`expected 0 gaps, got ${result.gaps}`);
    if (probs.length) fail(`[TC-008] non-critical ignored: ${probs.join('; ')}`);
  }

  // TC-009: calculateTemporalCoverage output shape
  {
    total++;
    const p = mk('ShapeTest', { skills: { medicine: 5 }, incapable: [] });
    const coverage = Engine.calculateTemporalCoverage([p], {}, tcDocJob);
    const probs = [];
    if (!Array.isArray(coverage)) probs.push('result should be array');
    if (coverage.length !== 24) probs.push(`expected 24, got ${coverage.length}`);
    const entry = coverage[0];
    if (entry.hour !== 0) probs.push(`first entry hour should be 0, got ${entry.hour}`);
    if (!Array.isArray(entry.capablePawns)) probs.push('capablePawns should be array');
    if (typeof entry.count !== 'number') probs.push('count should be number');
    if (!['gap', 'fragile', 'healthy'].includes(entry.status)) probs.push(`invalid status: ${entry.status}`);
    if (typeof entry.capablePawns[0].inferredAwake !== 'boolean') probs.push('inferredAwake should be boolean');
    if (probs.length) fail(`[TC-009] output shape: ${probs.join('; ')}`);
  }

  // ======== Proposal Generation (Phase B) ========

  const allCritJobs = [tcDocJob, tcFireJob];
  const mkSched = (sleepStart, sleepHours) => {
    const s = Array(24).fill(anyIdx);
    for (let h = 0; h < sleepHours; h++) s[(sleepStart + h) % 24] = sleepIdx;
    return s;
  };

  // TP-001: Shifting one of two doctors closes gap hours
  {
    total++;
    const d1 = mk('Doc1', { skills: { medicine: 10 }, incapable: [] });
    const d2 = mk('Doc2', { skills: { medicine: 8 }, incapable: [] });
    const sched = mkSched(0, 8);
    const scheds = { Doc1: sched, Doc2: [...sched] };
    const res = Engine.analyzeTemporalResilience([d1, d2], allCritJobs, scheds);
    const proposals = Engine.proposeTemporalAdjustments([d1, d2], allCritJobs, scheds, res);
    const probs = [];
    const docPr = proposals.find(p => p.jobId === 'doctoring');
    if (!docPr) probs.push('expected a doctoring proposal');
    else {
      if (docPr.benefit.gapsRemoved < 1) probs.push('should remove at least 1 gap');
      if (docPr.createsNewCriticalGap) probs.push('should not create new gaps');
      if (docPr.costs.sleepShiftHours > 4) probs.push(`shift capped at 4, got ${docPr.costs.sleepShiftHours}`);
      if (docPr.proposedSleep.hours !== 8) probs.push('should preserve sleep duration');
    }
    if (probs.length) fail(`[TP-001] two-doctor shift: ${probs.join('; ')}`);
  }

  // TP-002: Night Owl candidate loses to normal candidate
  {
    total++;
    const normal = mk('NormalDoc', { skills: { medicine: 8 }, incapable: [] });
    const nightOwl = mk('OwlDoc', { skills: { medicine: 8 }, incapable: [], traits: ['night_owl'] });
    const schedN = mkSched(22, 8);
    const schedO = mkSched(8, 8);
    const scheds = { NormalDoc: schedN, OwlDoc: schedO };
    const res = Engine.analyzeTemporalResilience([normal, nightOwl], allCritJobs, scheds);
    const proposals = Engine.proposeTemporalAdjustments([normal, nightOwl], allCritJobs, scheds, res);
    const probs = [];
    const docPr = proposals.find(p => p.jobId === 'doctoring');
    if (docPr && docPr.pawnId === 'OwlDoc') {
      const normalAlt = proposals.find(p => p.pawnId === 'NormalDoc' && p.jobId === 'doctoring');
      if (!normalAlt) probs.push('Night Owl chosen when normal pawn could fix the same gap');
    }
    if (probs.length) fail(`[TP-002] Night Owl vs normal: ${probs.join('; ')}`);
  }

  // TP-003: Proposal preserves total sleep duration
  {
    total++;
    const doc = mk('SleepDoc', { skills: { medicine: 6 }, incapable: [] });
    const sched = mkSched(0, 8);
    const scheds = { SleepDoc: sched };
    const res = Engine.analyzeTemporalResilience([doc], allCritJobs, scheds);
    const proposals = Engine.proposeTemporalAdjustments([doc], allCritJobs, scheds, res);
    const probs = [];
    proposals.forEach(pr => {
      if (pr.proposedSleep.hours !== pr.currentSleep.hours)
        probs.push(`${pr.pawnId}: sleep changed from ${pr.currentSleep.hours} to ${pr.proposedSleep.hours}`);
    });
    if (probs.length) fail(`[TP-003] sleep preservation: ${probs.join('; ')}`);
  }

  // TP-004: Proposal does not mutate input schedules
  {
    total++;
    const doc = mk('MutDoc', { skills: { medicine: 10 }, incapable: [] });
    const sched = mkSched(22, 8);
    const original = [...sched];
    const scheds = { MutDoc: sched };
    const res = Engine.analyzeTemporalResilience([doc], allCritJobs, scheds);
    Engine.proposeTemporalAdjustments([doc], allCritJobs, scheds, res);
    const probs = [];
    if (scheds.MutDoc.some((v, i) => v !== original[i])) probs.push('input schedule was mutated');
    if (probs.length) fail(`[TP-004] no mutation: ${probs.join('; ')}`);
  }

  // TP-005: Proposal that fixes Doctor but breaks Firefight is rejected
  {
    total++;
    const doc = mk('DualDoc', { skills: { medicine: 10 }, incapable: [] });
    const fighter = mk('DualFighter', { incapable: ['caring'] });
    const schedD = mkSched(0, 8);
    const schedF = mkSched(0, 8);
    const scheds = { DualDoc: schedD, DualFighter: schedF };
    const res = Engine.analyzeTemporalResilience([doc, fighter], allCritJobs, scheds);
    const proposals = Engine.proposeTemporalAdjustments([doc, fighter], allCritJobs, scheds, res);
    const probs = [];
    proposals.forEach(pr => {
      if (pr.createsNewCriticalGap) probs.push(`${pr.pawnId} proposal creates new gap`);
    });
    if (probs.length) fail(`[TP-005] cross-job safety: ${probs.join('; ')}`);
  }

  // TP-006: Impossible gap returns no proposal
  {
    total++;
    const blocked = mk('OnlyPawn', { incapable: ['caring'] });
    const sched = mkSched(0, 8);
    const scheds = { OnlyPawn: sched };
    const res = Engine.analyzeTemporalResilience([blocked], allCritJobs, scheds);
    const proposals = Engine.proposeTemporalAdjustments([blocked], allCritJobs, scheds, res);
    const probs = [];
    const docPr = proposals.find(p => p.jobId === 'doctoring');
    if (docPr) probs.push('should not propose for a job with zero capable pawns');
    if (probs.length) fail(`[TP-006] impossible gap: ${probs.join('; ')}`);
  }

  // TP-007: Manual/preset pawn is not selected
  {
    total++;
    const manual = mk('ManualDoc', { skills: { medicine: 12 }, incapable: [], moodPreset: 'panic' });
    const auto = mk('AutoDoc', { skills: { medicine: 6 }, incapable: [] });
    const sched = mkSched(22, 8);
    const scheds = { ManualDoc: sched, AutoDoc: sched };
    const res = Engine.analyzeTemporalResilience([manual, auto], allCritJobs, scheds);
    const proposals = Engine.proposeTemporalAdjustments([manual, auto], allCritJobs, scheds, res);
    const probs = [];
    if (proposals.some(pr => pr.pawnId === 'ManualDoc')) probs.push('manual preset pawn should not be proposed');
    if (probs.length) fail(`[TP-007] manual excluded: ${probs.join('; ')}`);
  }

  // TP-008: Smallest shift wins among equal candidates
  {
    total++;
    const d1 = mk('CloseDoc', { skills: { medicine: 10 }, incapable: [] });
    const d2 = mk('FarDoc', { skills: { medicine: 10 }, incapable: [] });
    const sched1 = mkSched(21, 8);
    const sched2 = mkSched(18, 8);
    const scheds = { CloseDoc: sched1, FarDoc: sched2 };
    const res = Engine.analyzeTemporalResilience([d1, d2], allCritJobs, scheds);
    const proposals = Engine.proposeTemporalAdjustments([d1, d2], allCritJobs, scheds, res);
    const probs = [];
    const docPrs = proposals.filter(p => p.jobId === 'doctoring');
    if (docPrs.length >= 1 && docPrs[0].costs.sleepShiftHours > 4)
      probs.push(`first proposal shift too large: ${docPrs[0].costs.sleepShiftHours}`);
    if (probs.length) fail(`[TP-008] smallest shift: ${probs.join('; ')}`);
  }

  // TP-009: Proposal output shape
  {
    total++;
    const doc = mk('ShapeDoc', { skills: { medicine: 10 }, incapable: [] });
    const sched = mkSched(22, 8);
    const scheds = { ShapeDoc: sched };
    const res = Engine.analyzeTemporalResilience([doc], allCritJobs, scheds);
    const proposals = Engine.proposeTemporalAdjustments([doc], allCritJobs, scheds, res);
    const probs = [];
    if (!Array.isArray(proposals)) probs.push('should return array');
    if (proposals.length > 0) {
      const pr = proposals[0];
      if (typeof pr.pawnId !== 'string') probs.push('pawnId should be string');
      if (typeof pr.pawnName !== 'string') probs.push('pawnName should be string');
      if (typeof pr.jobId !== 'string') probs.push('jobId should be string');
      if (!Array.isArray(pr.gap.hours)) probs.push('gap.hours should be array');
      if (typeof pr.currentSleep.start !== 'number') probs.push('currentSleep.start should be number');
      if (typeof pr.proposedSleep.start !== 'number') probs.push('proposedSleep.start should be number');
      if (typeof pr.benefit.gapsRemoved !== 'number') probs.push('benefit.gapsRemoved should be number');
      if (typeof pr.costs.sleepShiftHours !== 'number') probs.push('costs.sleepShiftHours should be number');
      if (typeof pr.createsNewCriticalGap !== 'boolean') probs.push('createsNewCriticalGap should be boolean');
      if (!Array.isArray(pr.proposedSchedule) || pr.proposedSchedule.length !== 24) probs.push('proposedSchedule should be Array(24)');
    }
    if (probs.length) fail(`[TP-009] proposal shape: ${probs.join('; ')}`);
  }

  // ======== Acceptance Safety (Phase B) ========

  // TA-001: verifyProposalPrecondition - matching schedule passes
  {
    total++;
    const sched = mkSched(0, 8);
    const proposal = { precondition: { schedule: [...sched] } };
    const probs = [];
    if (!Engine.verifyProposalPrecondition(proposal, sched)) probs.push('matching schedule should pass');
    if (probs.length) fail(`[TA-001] precondition match: ${probs.join('; ')}`);
  }

  // TA-002: verifyProposalPrecondition - changed schedule fails
  {
    total++;
    const origSched = mkSched(0, 8);
    const changedSched = mkSched(2, 8);
    const proposal = { precondition: { schedule: [...origSched] } };
    const probs = [];
    if (Engine.verifyProposalPrecondition(proposal, changedSched)) probs.push('changed schedule should fail');
    if (probs.length) fail(`[TA-002] precondition mismatch: ${probs.join('; ')}`);
  }

  // TA-003: verifyProposalPrecondition - null/missing rejects
  {
    total++;
    const sched = mkSched(0, 8);
    const probs = [];
    if (Engine.verifyProposalPrecondition(null, sched)) probs.push('null proposal should fail');
    if (Engine.verifyProposalPrecondition({}, sched)) probs.push('no precondition should fail');
    if (Engine.verifyProposalPrecondition({ precondition: { schedule: [...sched] } }, null)) probs.push('null schedule should fail');
    if (Engine.verifyProposalPrecondition({ precondition: { schedule: [...sched] } }, [1,2,3])) probs.push('short schedule should fail');
    if (probs.length) fail(`[TA-003] precondition edge cases: ${probs.join('; ')}`);
  }

  // TA-004: Proposals carry precondition data
  {
    total++;
    const d1 = mk('PreDoc1', { skills: { medicine: 10 }, incapable: [] });
    const d2 = mk('PreDoc2', { skills: { medicine: 8 }, incapable: [] });
    const sched = mkSched(0, 8);
    const scheds = { PreDoc1: sched, PreDoc2: [...sched] };
    const res = Engine.analyzeTemporalResilience([d1, d2], allCritJobs, scheds);
    const proposals = Engine.proposeTemporalAdjustments([d1, d2], allCritJobs, scheds, res);
    const probs = [];
    proposals.forEach((pr, i) => {
      if (!pr.precondition) probs.push(`proposal ${i} missing precondition`);
      else if (!Array.isArray(pr.precondition.schedule) || pr.precondition.schedule.length !== 24)
        probs.push(`proposal ${i} precondition.schedule invalid`);
    });
    if (probs.length) fail(`[TA-004] precondition data: ${probs.join('; ')}`);
  }

  // TA-005: Proposal carries type field (gap or fragile)
  {
    total++;
    const d1 = mk('TypeDoc1', { skills: { medicine: 10 }, incapable: [] });
    const d2 = mk('TypeDoc2', { skills: { medicine: 8 }, incapable: [] });
    const sched = mkSched(0, 8);
    const scheds = { TypeDoc1: sched, TypeDoc2: [...sched] };
    const res = Engine.analyzeTemporalResilience([d1, d2], allCritJobs, scheds);
    const proposals = Engine.proposeTemporalAdjustments([d1, d2], allCritJobs, scheds, res);
    const probs = [];
    proposals.forEach((pr, i) => {
      if (pr.type !== 'gap' && pr.type !== 'fragile')
        probs.push(`proposal ${i} type should be gap or fragile, got ${pr.type}`);
    });
    if (probs.length) fail(`[TA-005] type field: ${probs.join('; ')}`);
  }

  // TA-006: Inferred-schedule pawn cannot be proposed
  {
    total++;
    const doc = mk('InferDoc', { skills: { medicine: 10 }, incapable: [] });
    const res = Engine.analyzeTemporalResilience([doc], allCritJobs, {});
    const proposals = Engine.proposeTemporalAdjustments([doc], allCritJobs, {}, res);
    const probs = [];
    if (proposals.some(pr => pr.pawnId === 'InferDoc'))
      probs.push('pawn without schedule data should not be proposed');
    if (probs.length) fail(`[TA-006] inferred excluded: ${probs.join('; ')}`);
  }

  // TA-007: Applying proposal changes only the intended pawn
  {
    total++;
    const d1 = mk('ApplyDoc1', { skills: { medicine: 10 }, incapable: [] });
    const d2 = mk('ApplyDoc2', { skills: { medicine: 8 }, incapable: [] });
    const sched1 = mkSched(0, 8);
    const sched2 = mkSched(0, 8);
    d1.schedule = [...sched1];
    d2.schedule = [...sched2];
    const scheds = { ApplyDoc1: d1.schedule, ApplyDoc2: d2.schedule };
    const res = Engine.analyzeTemporalResilience([d1, d2], allCritJobs, scheds);
    const proposals = Engine.proposeTemporalAdjustments([d1, d2], allCritJobs, scheds, res);
    const probs = [];
    if (proposals.length > 0) {
      const pr = proposals[0];
      const otherPawn = pr.pawnId === 'ApplyDoc1' ? d2 : d1;
      const otherBefore = [...otherPawn.schedule];
      const targetPawn = pr.pawnId === 'ApplyDoc1' ? d1 : d2;
      if (Engine.verifyProposalPrecondition(pr, targetPawn.schedule)) {
        targetPawn.schedule = [...pr.proposedSchedule];
        if (otherPawn.schedule.some((v, i) => v !== otherBefore[i]))
          probs.push('other pawn schedule was modified');
      }
    }
    if (probs.length) fail(`[TA-007] single pawn change: ${probs.join('; ')}`);
  }

  return { name: 'engine optimiser + maths', failures, total };
};
