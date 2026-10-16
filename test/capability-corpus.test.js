/**
 * C1 Capability Corpus - Frozen regression fixtures.
 * Freezes the current behaviour of evaluateJobPermission(), isIncapable(),
 * effectiveSkill(), calculateRealWorkSpeed(), calculateWorkSpeedMod(),
 * evaluatePawnJob(), optimizeSchedules(), calculateTemporalCoverage(),
 * and analyzeTemporalResilience() before Phase C architectural changes.
 *
 * Every expected value was observed from current production, not predetermined.
 * No production function is reimplemented - all come from real modules.
 * Stable IDs: CAP-C-NNN (capability), TEMP-C-NNN (temporal).
 */
const { loadScripts } = require('./_harness');
const vm = require('vm');
const assert = require('assert');

module.exports = function run() {
  // App stub: only helpers defined in app.js that app-pawns.js calls.
  // The functions under test (effectiveSkill, isIncapable, _manipulationLost,
  // _hediffActiveIncaps, _resolveGeneDef, _resolveBackstory) come from the
  // real app-pawns.js loaded via the harness.
  const App = {
    state: {
      customXenotypes: {},
      customTraits: {},
      customGenes: {},
      customJobs: [],
      customBackstories: {},
      hediffCatalog: [],
      precepts: {},
      ideology: { memes: [], precepts: {} },
      prostheticEfficiency: {},
      shiftTypes: ['Anything', 'Sleep', 'Work', 'Recreation'],
      shiftColors: ['#555', '#446', '#373', '#a83'],
      priorities: {},
    },
    // Placeholders - replaced after loading with real-data versions
    getXeno() { return { uvSensitivity: 0, genes: [], skillMods: {}, incapable: [] }; },
    getTrait() { return null; },
    getRole() { return { id: 'none', skillMods: {}, workSpeed: 0, incap: [] }; },
    getIdeoEffects() { return { mood: 0, workSpeed: 0, combatSkill: 0, socialSkill: 0, researchSpeed: 0 }; },
    _passionMeta() { return { bucket: 0 }; },
    _passionValue() { return 0; },
  };

  const ctx = loadScripts(['data.js', 'engine.js', 'app-pawns.js'], {
    App,
    document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
    window: {},
    localStorage: { getItem: () => null, setItem: () => {} },
  });

  // Extract lexical constants from sandbox scope
  vm.runInContext([
    'globalThis._PX = PRESET_XENOTYPES',
    'globalThis._DR = DEFAULT_ROLES',
    'globalThis._TR = TRAITS',
  ].join(';'), ctx);

  const PX = ctx._PX;
  const DR = ctx._DR;
  const TR = ctx._TR;

  // Wire App helpers to use real data.js constants
  App.getXeno = function(id) {
    const all = { ...PX, ...(this.state.customXenotypes || {}) };
    return all[id] || PX.baseliner;
  };
  App.getTrait = function(id) {
    return [...TR, ...Object.entries(this.state.customTraits || {}).map(([k, v]) => ({ ...v, id: k }))].find(t => t.id === id);
  };
  App.getRole = function(id) {
    return DR.find(r => r.id === id) || DR[0];
  };

  const Engine = ctx.Engine;
  const JOBS = ctx.JOBS;

  let failures = 0, total = 0;
  const fail = (msg) => { failures++; console.log('  FAIL', msg); };

  const mk = (id, over = {}) => Object.assign({
    id, name: id, traits: [], xenotype: null, incapable: [],
    skills: {}, schedule: Array(24).fill(0), moodPreset: 'normal',
    health: [], childhood: null, adulthood: null, role: 'none',
  }, over);

  // Normalized deep equality for permission results
  function normalizePermission(result) {
    return {
      status: result.status,
      hardBlocks: result.hardBlocks.map(b => ({
        source: b.source,
        ...(b.sourceId !== undefined ? { sourceId: b.sourceId } : {}),
        id: b.id,
        reason: b.reason,
      })),
      uncertainties: result.uncertainties.map(u => ({
        dimension: u.dimension,
        source: u.source,
        reason: u.reason,
      })),
    };
  }

  function assertDeepEqual(actual, expected, label) {
    total++;
    try {
      // JSON round-trip strips VM sandbox realm context so cross-realm
      // objects compare correctly with deepStrictEqual.
      assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)), expected);
    } catch (e) {
      fail(`[${label}] ${e.message}`);
    }
  }

  // Helper: reset hediff state between scenarios
  function resetHediffState() {
    App.state.hediffCatalog = [];
    App._hdmCacheSrc = null;
  }

  // ======================================================================
  // PERMISSION CORPUS: CAP-C-001 through CAP-C-016
  // Freezes evaluateJobPermission() and isIncapable() using real production.
  // ======================================================================

  const miningJob = JOBS.find(j => j.id === 'mining');
  const firefightJob = JOBS.find(j => j.id === 'firefight');
  const constructJob = JOBS.find(j => j.id === 'construction');
  const huntingJob = JOBS.find(j => j.id === 'hunting');

  // CAP-C-001: Vanilla baseline - no blocks, allowed
  {
    const pawn = mk('vanilla', { skills: { mine: 8, construct: 5 } });
    assertDeepEqual(
      normalizePermission(Engine.evaluateJobPermission(pawn, miningJob)),
      { status: 'allowed', hardBlocks: [], uncertainties: [] },
      'CAP-C-001 perm');
    total++; if (App.isIncapable(pawn, miningJob) !== false) fail('CAP-C-001 incap');
  }

  // CAP-C-002: Manual/backstory incapable array from save
  {
    const pawn = mk('bs_manual', { incapable: ['violence'] });
    assertDeepEqual(
      normalizePermission(Engine.evaluateJobPermission(pawn, firefightJob)),
      {
        status: 'blocked',
        hardBlocks: [{ source: 'backstory/manual', sourceId: null, id: 'violence', reason: 'Work tag "violence" disabled by backstory/manual' }],
        uncertainties: []
      },
      'CAP-C-002 perm');
    total++; if (App.isIncapable(pawn, firefightJob) !== true) fail('CAP-C-002 incap');
  }

  // CAP-C-003: Trait work block (Pyromaniac disables firefight)
  {
    const pawn = mk('pyro', { traits: ['pyromaniac'] });
    assertDeepEqual(
      normalizePermission(Engine.evaluateJobPermission(pawn, firefightJob)),
      {
        status: 'blocked',
        hardBlocks: [{ source: 'trait', sourceId: 'pyromaniac', id: 'firefight', reason: 'Work tag "firefight" disabled by trait' }],
        uncertainties: []
      },
      'CAP-C-003 perm');
    total++; if (App.isIncapable(pawn, firefightJob) !== true) fail('CAP-C-003 incap');
  }

  // CAP-C-004: Gene work block (gene_incap_violence disables violence)
  {
    App.state.customXenotypes['__gene_incap_xeno'] = {
      label: 'Test', color: '#fff', skillMods: {}, incapable: [],
      genes: ['gene_incap_violence'], uvSensitivity: 0
    };
    const pawn = mk('gene_block', { xenotype: '__gene_incap_xeno' });
    assertDeepEqual(
      normalizePermission(Engine.evaluateJobPermission(pawn, huntingJob)),
      {
        status: 'blocked',
        hardBlocks: [{ source: 'gene', sourceId: 'gene_incap_violence', id: 'violence', reason: 'Work tag "violence" disabled by gene' }],
        uncertainties: []
      },
      'CAP-C-004 perm');
    total++; if (App.isIncapable(pawn, huntingJob) !== true) fail('CAP-C-004 incap');
    delete App.state.customXenotypes['__gene_incap_xeno'];
  }

  // CAP-C-005: Backstory work block (AccursedChild88 disables mining)
  {
    const pawn = mk('bs_block', { childhood: 'AccursedChild88', skills: { mine: 5 } });
    assertDeepEqual(
      normalizePermission(Engine.evaluateJobPermission(pawn, miningJob)),
      {
        status: 'blocked',
        hardBlocks: [{ source: 'backstory', sourceId: 'AccursedChild88', id: 'mining', reason: 'Work tag "mining" disabled by backstory' }],
        uncertainties: []
      },
      'CAP-C-005 perm');
    total++; if (App.isIncapable(pawn, miningJob) !== true) fail('CAP-C-005 incap');
  }

  // CAP-C-006: Downed pawn - early return, blocked for all
  {
    const pawn = mk('downed', { downed: true });
    assertDeepEqual(
      normalizePermission(Engine.evaluateJobPermission(pawn, miningJob)),
      {
        status: 'blocked',
        hardBlocks: [{ source: 'status', id: 'downed', reason: 'Incapacitated in bed' }],
        uncertainties: []
      },
      'CAP-C-006 perm');
    total++; if (App.isIncapable(pawn, miningJob) !== true) fail('CAP-C-006 incap');
  }

  // CAP-C-007: Age gate - too young (age 5, construction requires 10)
  {
    const pawn = mk('young', { bioAge: 5 });
    assertDeepEqual(
      normalizePermission(Engine.evaluateJobPermission(pawn, constructJob)),
      {
        status: 'blocked',
        hardBlocks: [{ source: 'age', id: 'too_young', reason: 'Under 10 (age 5)' }],
        uncertainties: []
      },
      'CAP-C-007 perm');
    total++; if (App.isIncapable(pawn, constructJob) !== true) fail('CAP-C-007 incap');
  }

  // CAP-C-008: Age gate - old enough (age 12 >= 10)
  {
    const pawn = mk('old_enough', { bioAge: 12, skills: { construct: 3 } });
    assertDeepEqual(
      normalizePermission(Engine.evaluateJobPermission(pawn, constructJob)),
      { status: 'allowed', hardBlocks: [], uncertainties: [] },
      'CAP-C-008 perm');
    total++; if (App.isIncapable(pawn, constructJob) !== false) fail('CAP-C-008 incap');
  }

  // CAP-C-009: Both manipulation sides lost (left arm idx 25, right arm idx 36)
  {
    const pawn = mk('no_arms', {
      health: [
        { partIdx: 25, type: 'missing', def: 'MissingBodyPart' },
        { partIdx: 36, type: 'missing', def: 'MissingBodyPart' },
      ]
    });
    assertDeepEqual(
      normalizePermission(Engine.evaluateJobPermission(pawn, constructJob)),
      {
        status: 'blocked',
        hardBlocks: [{ source: 'capacity', id: 'no_manipulation', reason: 'No working arms/hands' }],
        uncertainties: []
      },
      'CAP-C-009 perm');
    total++; if (App.isIncapable(pawn, constructJob) !== true) fail('CAP-C-009 incap');
    total++; if (App._manipulationLost(pawn) !== true) fail('CAP-C-009 manipLost');
  }

  // CAP-C-010: One side lost only - still has manipulation
  {
    const pawn = mk('one_arm', {
      health: [{ partIdx: 25, type: 'missing', def: 'MissingBodyPart' }]
    });
    assertDeepEqual(
      normalizePermission(Engine.evaluateJobPermission(pawn, constructJob)),
      { status: 'allowed', hardBlocks: [], uncertainties: [] },
      'CAP-C-010 perm');
    total++; if (App.isIncapable(pawn, constructJob) !== false) fail('CAP-C-010 incap');
    total++; if (App._manipulationLost(pawn) !== false) fail('CAP-C-010 manipLost');
  }

  // CAP-C-011: Prosthetic restores capability (both arms missing, one replaced)
  {
    const pawn = mk('prosthetic', {
      health: [
        { partIdx: 25, type: 'missing', def: 'MissingBodyPart' },
        { partIdx: 36, type: 'missing', def: 'MissingBodyPart' },
        { partIdx: 25, type: 'replaced', def: 'BionicArm' },
      ]
    });
    assertDeepEqual(
      normalizePermission(Engine.evaluateJobPermission(pawn, constructJob)),
      { status: 'allowed', hardBlocks: [], uncertainties: [] },
      'CAP-C-011 perm');
    total++; if (App.isIncapable(pawn, constructJob) !== false) fail('CAP-C-011 incap');
    total++; if (App._manipulationLost(pawn) !== false) fail('CAP-C-011 manipLost');
  }

  // CAP-C-012: Hediff work block (violence disabled at severity 0)
  {
    App.state.hediffCatalog = [
      { def: 'TestDisease', disabledWorkStages: [{ min: 0, work: ['violence'] }] }
    ];
    App._hdmCacheSrc = null;
    const pawn = mk('hediff_block', {
      health: [{ def: 'TestDisease', severity: 0.5 }]
    });
    assertDeepEqual(
      normalizePermission(Engine.evaluateJobPermission(pawn, firefightJob)),
      {
        status: 'blocked',
        hardBlocks: [{ source: 'hediff', sourceId: null, id: 'violence', reason: 'Work tag "violence" disabled by hediff' }],
        uncertainties: []
      },
      'CAP-C-012 perm');
    total++; if (App.isIncapable(pawn, firefightJob) !== true) fail('CAP-C-012 incap');
    resetHediffState();
  }

  // CAP-C-013: Hediff below stage threshold - no block
  {
    App.state.hediffCatalog = [
      { def: 'StagedDisease', disabledWorkStages: [
        { min: 0, work: [] },
        { min: 0.5, work: ['violence'] }
      ]}
    ];
    App._hdmCacheSrc = null;
    const pawn = mk('hediff_below', {
      health: [{ def: 'StagedDisease', severity: 0.3 }]
    });
    assertDeepEqual(
      normalizePermission(Engine.evaluateJobPermission(pawn, firefightJob)),
      { status: 'allowed', hardBlocks: [], uncertainties: [] },
      'CAP-C-013 perm');
    total++; if (App.isIncapable(pawn, firefightJob) !== false) fail('CAP-C-013 incap');
    resetHediffState();
  }

  // CAP-C-014: Hediff above stage threshold - block kicks in
  {
    App.state.hediffCatalog = [
      { def: 'StagedDisease', disabledWorkStages: [
        { min: 0, work: [] },
        { min: 0.5, work: ['violence'] }
      ]}
    ];
    App._hdmCacheSrc = null;
    const pawn = mk('hediff_above', {
      health: [{ def: 'StagedDisease', severity: 0.7 }]
    });
    assertDeepEqual(
      normalizePermission(Engine.evaluateJobPermission(pawn, firefightJob)),
      {
        status: 'blocked',
        hardBlocks: [{ source: 'hediff', sourceId: null, id: 'violence', reason: 'Work tag "violence" disabled by hediff' }],
        uncertainties: []
      },
      'CAP-C-014 perm');
    total++; if (App.isIncapable(pawn, firefightJob) !== true) fail('CAP-C-014 incap');
    resetHediffState();
  }

  // CAP-C-015: Unknown/modded gene - uncertainty emitted
  {
    App.state.customXenotypes['__unresolved_xeno'] = {
      label: 'Modded', color: '#fff', skillMods: {}, incapable: [],
      genes: ['SomeModdedGene_Unknown'], uvSensitivity: 0
    };
    const pawn = mk('modded', { xenotype: '__unresolved_xeno' });
    assertDeepEqual(
      normalizePermission(Engine.evaluateJobPermission(pawn, miningJob)),
      {
        status: 'uncertain',
        hardBlocks: [],
        uncertainties: [{
          dimension: 'allowed',
          source: 'unresolved_genes',
          reason: '1 gene could not be resolved - work-tag effects unknown'
        }]
      },
      'CAP-C-015 perm');
    total++; if (App.isIncapable(pawn, miningJob) !== false) fail('CAP-C-015 incap');
    delete App.state.customXenotypes['__unresolved_xeno'];
  }

  // CAP-C-016: Multiple simultaneous blockers from different sources
  {
    App.state.customXenotypes['__multi_xeno'] = {
      label: 'Multi', color: '#fff', skillMods: {}, incapable: [],
      genes: ['gene_incap_violence'], uvSensitivity: 0
    };
    const pawn = mk('multi', {
      incapable: ['violence'],
      traits: ['pyromaniac'],
      xenotype: '__multi_xeno',
    });
    assertDeepEqual(
      normalizePermission(Engine.evaluateJobPermission(pawn, firefightJob)),
      {
        status: 'blocked',
        hardBlocks: [
          { source: 'backstory/manual', sourceId: null, id: 'violence', reason: 'Work tag "violence" disabled by backstory/manual' },
          { source: 'trait', sourceId: 'pyromaniac', id: 'firefight', reason: 'Work tag "firefight" disabled by trait' },
        ],
        uncertainties: []
      },
      'CAP-C-016 perm');
    total++; if (App.isIncapable(pawn, firefightJob) !== true) fail('CAP-C-016 incap');
    delete App.state.customXenotypes['__multi_xeno'];
  }

  // ======================================================================
  // SKILL + WORK-SPEED CORPUS: CAP-C-017 through CAP-C-030
  // Freezes effectiveSkill(), calculateRealWorkSpeed(), calculateWorkSpeedMod().
  // ======================================================================

  const haulingJob = JOBS.find(j => j.id === 'hauling');
  const cleaningJob = JOBS.find(j => j.id === 'cleaning');

  // CAP-C-017: Vanilla skill baseline
  {
    const p = mk('skill_vanilla', { skills: { mine: 8 } });
    total++; if (App.effectiveSkill(p, 'mine') !== 8) fail('CAP-C-017 mine');
    total++; if (App.effectiveSkill(p, 'cook') !== 0) fail('CAP-C-017 cook');
  }

  // CAP-C-018: Xenotype skill modifier (Hussar: shoot +8, plant -8)
  {
    const p = mk('skill_xeno', { xenotype: 'hussar', skills: { shoot: 5 } });
    total++; if (App.effectiveSkill(p, 'shoot') !== 13) fail('CAP-C-018 shoot');
    total++; if (App.effectiveSkill(p, 'plant') !== 0) fail('CAP-C-018 plant clamp');
  }

  // CAP-C-019: Gene skill modifier (gene_mining_good +4)
  {
    App.state.customXenotypes['__gene_skill_xeno'] = {
      label: 'T', color: '#fff', skillMods: {}, incapable: [],
      genes: ['gene_mining_good'], uvSensitivity: 0
    };
    const p = mk('skill_gene', { xenotype: '__gene_skill_xeno', skills: { mine: 6 } });
    total++; if (App.effectiveSkill(p, 'mine') !== 10) fail('CAP-C-019 mine');
    delete App.state.customXenotypes['__gene_skill_xeno'];
  }

  // CAP-C-020: Trait skill modifier (Gourmand cook +4, Brawler melee +4 shoot -10)
  {
    const p = mk('skill_trait', { traits: ['gourmand', 'brawler'], skills: { cook: 5, melee: 3, shoot: 8 } });
    total++; if (App.effectiveSkill(p, 'cook') !== 9) fail('CAP-C-020 cook');
    total++; if (App.effectiveSkill(p, 'melee') !== 7) fail('CAP-C-020 melee');
    total++; if (App.effectiveSkill(p, 'shoot') !== 0) fail('CAP-C-020 shoot clamp');
  }

  // CAP-C-021: Backstory skill modifier (AccursedChild88: Medicine +4, Intellectual +5, Construction -1)
  {
    const p = mk('skill_bs', { childhood: 'AccursedChild88', skills: { medicine: 3, intel: 2 } });
    total++; if (App.effectiveSkill(p, 'medicine') !== 7) fail('CAP-C-021 medicine');
    total++; if (App.effectiveSkill(p, 'intel') !== 7) fail('CAP-C-021 intel');
    total++; if (App.effectiveSkill(p, 'construct') !== 0) fail('CAP-C-021 construct clamp');
  }

  // CAP-C-022: Role skill modifier (Leader: social +4)
  {
    const p = mk('skill_role', { role: 'leader', skills: { social: 6 } });
    total++; if (App.effectiveSkill(p, 'social') !== 10) fail('CAP-C-022 social');
  }

  // CAP-C-023: Multi-source stacking (Hussar +8 shoot/melee, Brawler +4 melee -10 shoot, Leader +4 social)
  {
    const p = mk('skill_stack', { xenotype: 'hussar', traits: ['brawler'], role: 'leader', skills: { shoot: 5, melee: 3, social: 2 } });
    total++; if (App.effectiveSkill(p, 'shoot') !== 3) fail('CAP-C-023 shoot');
    total++; if (App.effectiveSkill(p, 'melee') !== 15) fail('CAP-C-023 melee');
    total++; if (App.effectiveSkill(p, 'social') !== 0) fail('CAP-C-023 social clamp');
  }

  // CAP-C-024: Current lower clamp (negative sum -> 0)
  {
    const p = mk('skill_low', { xenotype: 'hussar', skills: {} });
    total++; if (App.effectiveSkill(p, 'plant') !== 0) fail('CAP-C-024 plant');
  }

  // CAP-C-025: Current upper clamp (sum > 20 -> 20)
  {
    const p = mk('skill_high', { xenotype: 'hussar', skills: { shoot: 15 } });
    total++; if (App.effectiveSkill(p, 'shoot') !== 20) fail('CAP-C-025 shoot');
  }

  // CAP-C-026: Skillless work speed (hauling, no speedFormula)
  {
    const p = mk('ws_skillless', {});
    total++; if (Engine.calculateRealWorkSpeed(p, haulingJob) !== 1) fail('CAP-C-026 speed');
    total++; if (Engine.calculateWorkSpeedMod(p) !== 1) fail('CAP-C-026 mod');
    // WORK-001: skillless hauling must not substitute another skill
    total++; if (haulingJob.skill !== null) fail('CAP-C-026 WORK-001 hauling skill must be null');
    total++; if (cleaningJob.skill !== null) fail('CAP-C-026 WORK-001 cleaning skill must be null');
  }

  // CAP-C-027: Skilled work speed (mining, skill 10)
  {
    const p = mk('ws_skilled', { skills: { mine: 10 } });
    const speed = Engine.calculateRealWorkSpeed(p, miningJob);
    total++; if (Math.abs(speed - 1.24) > 1e-10) fail(`CAP-C-027 speed: got ${speed}, want 1.24`);
  }

  // CAP-C-028: Positive global work-speed modifier (Industrious +35%)
  {
    const p = mk('ws_pos', { traits: ['industrious'] });
    const mod = Engine.calculateWorkSpeedMod(p);
    total++; if (Math.abs(mod - 1.35) > 1e-10) fail(`CAP-C-028 mod: got ${mod}, want 1.35`);
  }

  // CAP-C-029: Negative global work-speed modifier (Lazy -20%)
  {
    const p = mk('ws_neg', { traits: ['lazy'] });
    const mod = Engine.calculateWorkSpeedMod(p);
    total++; if (Math.abs(mod - 0.8) > 1e-10) fail(`CAP-C-029 mod: got ${mod}, want 0.8`);
  }

  // CAP-C-030: Role work-speed modifier (Leader +10%, Production +50%)
  {
    const p1 = mk('ws_leader', { role: 'leader' });
    const mod1 = Engine.calculateWorkSpeedMod(p1);
    total++; if (Math.abs(mod1 - 1.1) > 1e-10) fail(`CAP-C-030 leader: got ${mod1}, want 1.1`);
    const p2 = mk('ws_prod', { role: 'production' });
    const mod2 = Engine.calculateWorkSpeedMod(p2);
    total++; if (Math.abs(mod2 - 1.5) > 1e-10) fail(`CAP-C-030 production: got ${mod2}, want 1.5`);
  }

  // ======================================================================
  // COMPOSITE JOB EVALUATION CORPUS: CAP-C-031 through CAP-C-042
  // Freezes evaluatePawnJob() full output shape using normalized deep equality.
  // ======================================================================

  function normalizePawnJob(result) {
    return JSON.parse(JSON.stringify({
      pawnId: result.pawnId,
      jobId: result.jobId,
      permission: normalizePermission(result.permission),
      skill: result.skill,
      work: result.work,
      advantages: result.advantages,
      penalties: result.penalties,
      confidence: result.confidence,
      evidence: result.evidence,
    }));
  }

  // CAP-C-031: Vanilla skilled job (mining, skill 10)
  {
    const p = mk('v', { skills: { mine: 10 } });
    assertDeepEqual(normalizePawnJob(Engine.evaluatePawnJob(p, miningJob)), {
      pawnId: 'v', jobId: 'mining',
      permission: { status: 'allowed', hardBlocks: [], uncertainties: [] },
      skill: { id: 'mine', level: 10, passion: 0, applicable: true },
      work: { speed: 1.24, globalModifier: 1 },
      advantages: ['mine 10'], penalties: [],
      confidence: { permission: 'high', skill: 'high', workSpeed: 'high', overall: 'high' },
      evidence: ['mine 10', '124% speed']
    }, 'CAP-C-031');
  }

  // CAP-C-032: Skillless job (hauling)
  {
    const p = mk('s', {});
    assertDeepEqual(normalizePawnJob(Engine.evaluatePawnJob(p, haulingJob)), {
      pawnId: 's', jobId: 'hauling',
      permission: { status: 'allowed', hardBlocks: [], uncertainties: [] },
      skill: { id: null, level: null, passion: null, applicable: false },
      work: { speed: 1, globalModifier: 1 },
      advantages: [], penalties: [],
      confidence: { permission: 'high', skill: 'high', workSpeed: 'high', overall: 'high' },
      evidence: ['Skillless job', '100% speed']
    }, 'CAP-C-032');
  }

  // CAP-C-033: Backstory/manual block (violence -> firefight)
  {
    const p = mk('bs', { incapable: ['violence'] });
    assertDeepEqual(normalizePawnJob(Engine.evaluatePawnJob(p, firefightJob)), {
      pawnId: 'bs', jobId: 'firefight',
      permission: { status: 'blocked',
        hardBlocks: [{ source: 'backstory/manual', sourceId: null, id: 'violence', reason: 'Work tag "violence" disabled by backstory/manual' }],
        uncertainties: [] },
      skill: { id: null, level: null, passion: null, applicable: false },
      work: { speed: 1, globalModifier: 1 },
      advantages: [], penalties: [],
      confidence: { permission: 'high', skill: 'high', workSpeed: 'high', overall: 'high' },
      evidence: ['Work tag "violence" disabled by backstory/manual', 'Skillless job', '100% speed']
    }, 'CAP-C-033');
  }

  // CAP-C-034: Trait block (pyromaniac -> firefight)
  {
    const p = mk('tr', { traits: ['pyromaniac'] });
    assertDeepEqual(normalizePawnJob(Engine.evaluatePawnJob(p, firefightJob)), {
      pawnId: 'tr', jobId: 'firefight',
      permission: { status: 'blocked',
        hardBlocks: [{ source: 'trait', sourceId: 'pyromaniac', id: 'firefight', reason: 'Work tag "firefight" disabled by trait' }],
        uncertainties: [] },
      skill: { id: null, level: null, passion: null, applicable: false },
      work: { speed: 1, globalModifier: 1 },
      advantages: [], penalties: [],
      confidence: { permission: 'high', skill: 'high', workSpeed: 'high', overall: 'high' },
      evidence: ['Work tag "firefight" disabled by trait', 'Skillless job', '100% speed']
    }, 'CAP-C-034');
  }

  // CAP-C-035: Gene block (gene_incap_violence -> hunting)
  {
    App.state.customXenotypes['__gene_v'] = {
      label: 'T', color: '#fff', skillMods: {}, incapable: [],
      genes: ['gene_incap_violence'], uvSensitivity: 0
    };
    const p = mk('gb', { xenotype: '__gene_v' });
    assertDeepEqual(normalizePawnJob(Engine.evaluatePawnJob(p, huntingJob)), {
      pawnId: 'gb', jobId: 'hunting',
      permission: { status: 'blocked',
        hardBlocks: [{ source: 'gene', sourceId: 'gene_incap_violence', id: 'violence', reason: 'Work tag "violence" disabled by gene' }],
        uncertainties: [] },
      skill: { id: 'shoot', level: 0, passion: 0, applicable: true },
      work: { speed: 1, globalModifier: 1 },
      advantages: [], penalties: [],
      confidence: { permission: 'high', skill: 'high', workSpeed: 'high', overall: 'high' },
      evidence: ['Work tag "violence" disabled by gene', 'shoot 0', '100% speed']
    }, 'CAP-C-035');
    delete App.state.customXenotypes['__gene_v'];
  }

  // CAP-C-036: Xenotype advantage (Hussar shoot +8, 19 unresolved genes -> uncertain)
  {
    const p = mk('xa', { xenotype: 'hussar', skills: { shoot: 5 } });
    assertDeepEqual(normalizePawnJob(Engine.evaluatePawnJob(p, huntingJob)), {
      pawnId: 'xa', jobId: 'hunting',
      permission: { status: 'uncertain', hardBlocks: [],
        uncertainties: [{ dimension: 'allowed', source: 'unresolved_genes', reason: '19 genes could not be resolved - work-tag effects unknown' }] },
      skill: { id: 'shoot', level: 13, passion: 0, applicable: true },
      work: { speed: 1, globalModifier: 1 },
      advantages: ['shoot 13', 'Xenotype affinity'], penalties: [],
      confidence: { permission: 'medium', skill: 'high', workSpeed: 'high', overall: 'medium' },
      evidence: ['shoot 13', '100% speed', '19 genes could not be resolved - work-tag effects unknown']
    }, 'CAP-C-036');
  }

  // CAP-C-037: Role advantage (Leader social +4, workSpeed +10%)
  {
    const wardenJob = JOBS.find(j => j.id === 'warden');
    const p = mk('ra', { role: 'leader', skills: { social: 8 } });
    assertDeepEqual(normalizePawnJob(Engine.evaluatePawnJob(p, wardenJob)), {
      pawnId: 'ra', jobId: 'warden',
      permission: { status: 'allowed', hardBlocks: [], uncertainties: [] },
      skill: { id: 'social', level: 12, passion: 0, applicable: true },
      work: { speed: 1.1, globalModifier: 1.1 },
      advantages: ['social 12', 'Role skill bonus', '110% work speed'], penalties: [],
      confidence: { permission: 'high', skill: 'high', workSpeed: 'high', overall: 'high' },
      evidence: ['social 12', '110% speed']
    }, 'CAP-C-037');
  }

  // CAP-C-038: Multi-source interaction (Hussar + Industrious + hunting)
  {
    const p = mk('multi', { xenotype: 'hussar', traits: ['industrious'], skills: { shoot: 5 } });
    assertDeepEqual(normalizePawnJob(Engine.evaluatePawnJob(p, huntingJob)), {
      pawnId: 'multi', jobId: 'hunting',
      permission: { status: 'uncertain', hardBlocks: [],
        uncertainties: [{ dimension: 'allowed', source: 'unresolved_genes', reason: '19 genes could not be resolved - work-tag effects unknown' }] },
      skill: { id: 'shoot', level: 13, passion: 0, applicable: true },
      work: { speed: 1.35, globalModifier: 1.35 },
      advantages: ['shoot 13', 'Xenotype affinity', '135% work speed'], penalties: [],
      confidence: { permission: 'medium', skill: 'high', workSpeed: 'high', overall: 'medium' },
      evidence: ['shoot 13', '135% speed', '19 genes could not be resolved - work-tag effects unknown']
    }, 'CAP-C-038');
  }

  // CAP-C-039: Downed pawn
  {
    const p = mk('d', { downed: true, skills: { mine: 5 } });
    assertDeepEqual(normalizePawnJob(Engine.evaluatePawnJob(p, miningJob)), {
      pawnId: 'd', jobId: 'mining',
      permission: { status: 'blocked',
        hardBlocks: [{ source: 'status', id: 'downed', reason: 'Incapacitated in bed' }],
        uncertainties: [] },
      skill: { id: 'mine', level: 5, passion: 0, applicable: true },
      work: { speed: 0.64, globalModifier: 1 },
      advantages: [], penalties: [],
      confidence: { permission: 'high', skill: 'high', workSpeed: 'high', overall: 'high' },
      evidence: ['Incapacitated in bed', 'mine 5', '64% speed']
    }, 'CAP-C-039');
  }

  // CAP-C-040: Missing-manipulation block
  {
    const p = mk('nm', {
      health: [
        { partIdx: 25, type: 'missing', def: 'MissingBodyPart' },
        { partIdx: 36, type: 'missing', def: 'MissingBodyPart' },
      ],
      skills: { construct: 8 }
    });
    assertDeepEqual(normalizePawnJob(Engine.evaluatePawnJob(p, constructJob)), {
      pawnId: 'nm', jobId: 'construction',
      permission: { status: 'blocked',
        hardBlocks: [{ source: 'capacity', id: 'no_manipulation', reason: 'No working arms/hands' }],
        uncertainties: [] },
      skill: { id: 'construct', level: 8, passion: 0, applicable: true },
      work: { speed: 1, globalModifier: 1 },
      advantages: [], penalties: [],
      confidence: { permission: 'high', skill: 'high', workSpeed: 'high', overall: 'high' },
      evidence: ['No working arms/hands', 'construct 8', '100% speed']
    }, 'CAP-C-040');
  }

  // CAP-C-041: Unknown/modded uncertainty
  {
    App.state.customXenotypes['__unr'] = {
      label: 'M', color: '#fff', skillMods: {}, incapable: [],
      genes: ['SomeModdedGene_Unknown'], uvSensitivity: 0
    };
    const p = mk('mod', { xenotype: '__unr', skills: { mine: 6 } });
    assertDeepEqual(normalizePawnJob(Engine.evaluatePawnJob(p, miningJob)), {
      pawnId: 'mod', jobId: 'mining',
      permission: { status: 'uncertain', hardBlocks: [],
        uncertainties: [{ dimension: 'allowed', source: 'unresolved_genes', reason: '1 gene could not be resolved - work-tag effects unknown' }] },
      skill: { id: 'mine', level: 6, passion: 0, applicable: true },
      work: { speed: 0.76, globalModifier: 1 },
      advantages: [], penalties: [],
      confidence: { permission: 'medium', skill: 'high', workSpeed: 'high', overall: 'medium' },
      evidence: ['mine 6', '76% speed', '1 gene could not be resolved - work-tag effects unknown']
    }, 'CAP-C-041');
    delete App.state.customXenotypes['__unr'];
  }

  // CAP-C-042: High-skill expert (mine 18 -> "mine 18 (expert)")
  {
    const p = mk('exp', { skills: { mine: 18 } });
    assertDeepEqual(normalizePawnJob(Engine.evaluatePawnJob(p, miningJob)), {
      pawnId: 'exp', jobId: 'mining',
      permission: { status: 'allowed', hardBlocks: [], uncertainties: [] },
      skill: { id: 'mine', level: 18, passion: 0, applicable: true },
      work: { speed: 2.2, globalModifier: 1 },
      advantages: ['mine 18 (expert)'], penalties: [],
      confidence: { permission: 'high', skill: 'high', workSpeed: 'high', overall: 'high' },
      evidence: ['mine 18', '220% speed']
    }, 'CAP-C-042');
  }

  // ======================================================================
  // TEMPORAL SCHEDULER CORPUS: TEMP-C-001 through TEMP-C-015
  // Exact 24-hour arrays include September 2026 coverage/sleep corrections.
  // Other C1 work, coverage and resilience fixtures below remain frozen.
  // ======================================================================

  function assertExactSchedule(actual, expected, label) {
    total++;
    if (!Array.isArray(actual) || actual.length !== 24) {
      fail(`[${label}] schedule not 24-array: length=${actual && actual.length}`);
      return;
    }
    for (let i = 0; i < 24; i++) {
      if (actual[i] !== expected[i]) {
        fail(`[${label}] hour ${i}: got ${actual[i]}, want ${expected[i]} | actual=[${actual.join(',')}]`);
        return;
      }
    }
  }

  function scheduleCounts(sched) {
    const c = { sleep: 0, work: 0, rec: 0, any: 0 };
    sched.forEach(v => { if (v===1) c.sleep++; else if (v===2) c.work++; else if (v===3) c.rec++; else c.any++; });
    return c;
  }

  function runSchedule(pawns) {
    Engine.optimizeSchedules(pawns);
    return pawns;
  }

  // TEMP-C-001: Vanilla baseline
  {
    const [p] = runSchedule([mk('v1')]);
    assertExactSchedule(p.schedule,
      [1,1,1,1,1,3,3,2,2,2,2,2,2,2,2,0,0,0,0,0,0,1,1,1],
      'TEMP-C-001');
    const c = scheduleCounts(p.schedule);
    total++; if (c.sleep !== 8) fail('TEMP-C-001 sleep count');
    total++; if (c.work !== 8) fail('TEMP-C-001 work count');
    total++; if (c.rec !== 2) fail('TEMP-C-001 rec count');
  }

  // TEMP-C-002: Night Owl
  {
    const [p] = runSchedule([mk('no', { traits: ['night_owl'] })]);
    assertExactSchedule(p.schedule,
      [2,2,2,2,0,0,0,0,0,0,1,1,1,1,1,1,1,1,3,3,2,2,2,2],
      'TEMP-C-002');
  }

  // TEMP-C-003: UV-sensitive (Sanguophage, uvSensitivity=1)
  {
    const [p] = runSchedule([mk('uv', { xenotype: 'sanguophage' })]);
    assertExactSchedule(p.schedule,
      [0,0,0,0,0,0,1,1,1,3,3,2,2,2,2,2,2,2,2,0,0,0,0,0],
      'TEMP-C-003');
  }

  // TEMP-C-004: Undergrounder without UV sensitivity (same as vanilla)
  {
    const [p] = runSchedule([mk('ug', { traits: ['undergrounder'] })]);
    assertExactSchedule(p.schedule,
      [1,1,1,1,1,3,3,2,2,2,2,2,2,2,2,0,0,0,0,0,0,1,1,1],
      'TEMP-C-004');
  }

  // TEMP-C-005: Quick Sleeper (6 sleep)
  {
    const [p] = runSchedule([mk('qs', { traits: ['quick_sleeper'] })]);
    assertExactSchedule(p.schedule,
      [1,1,1,3,3,2,2,2,2,2,2,2,2,0,0,0,0,0,0,0,0,1,1,1],
      'TEMP-C-005');
    total++; if (scheduleCounts(p.schedule).sleep !== 6) fail('TEMP-C-005 sleep count');
  }

  // TEMP-C-006: Sleepless (gene_no_sleep, 0 sleep)
  {
    App.state.customXenotypes['__sleepless'] = {
      label: 'SL', color: '#fff', skillMods: {}, incapable: [],
      genes: ['gene_no_sleep'], uvSensitivity: 0
    };
    const [p] = runSchedule([mk('sl', { xenotype: '__sleepless' })]);
    assertExactSchedule(p.schedule,
      [0,0,0,0,0,0,2,2,2,2,2,2,2,2,0,0,0,0,3,3,0,0,0,0],
      'TEMP-C-006');
    total++; if (scheduleCounts(p.schedule).sleep !== 0) fail('TEMP-C-006 sleep count');
    delete App.state.customXenotypes['__sleepless'];
  }

  // TEMP-C-007: Low Sleep (LowSleep gene, 3 sleep)
  {
    App.state.customXenotypes['__lowsleep'] = {
      label: 'LS', color: '#fff', skillMods: {}, incapable: [],
      genes: ['LowSleep'], uvSensitivity: 0
    };
    const [p] = runSchedule([mk('ls', { xenotype: '__lowsleep' })]);
    assertExactSchedule(p.schedule,
      [3,3,2,2,2,2,2,2,2,2,0,0,0,0,0,0,0,0,0,0,0,1,1,1],
      'TEMP-C-007');
    total++; if (scheduleCounts(p.schedule).sleep !== 3) fail('TEMP-C-007 sleep count');
    delete App.state.customXenotypes['__lowsleep'];
  }

  // TEMP-C-008: Body Mastery (0 sleep, same as sleepless)
  {
    const [p] = runSchedule([mk('bm', { traits: ['body_mastery'] })]);
    assertExactSchedule(p.schedule,
      [0,0,0,0,0,0,2,2,2,2,2,2,2,2,0,0,0,0,3,3,0,0,0,0],
      'TEMP-C-008');
    total++; if (scheduleCounts(p.schedule).sleep !== 0) fail('TEMP-C-008 sleep count');
  }

  // TEMP-C-009: Psycaster meditation (no special handling in current production - vanilla schedule)
  {
    const [p] = runSchedule([mk('psy', { psycaster: true })]);
    assertExactSchedule(p.schedule,
      [1,1,1,1,1,3,3,2,2,2,2,2,2,2,2,0,0,0,0,0,0,1,1,1],
      'TEMP-C-009');
  }

  // TEMP-C-010: Depressive (3 rec)
  {
    const [p] = runSchedule([mk('dep', { traits: ['depressive'] })]);
    assertExactSchedule(p.schedule,
      [1,1,1,1,1,3,3,3,2,2,2,2,2,2,2,2,0,0,0,0,0,1,1,1],
      'TEMP-C-010');
    total++; if (scheduleCounts(p.schedule).rec !== 3) fail('TEMP-C-010 rec count');
  }

  // TEMP-C-011: Neurotic (3 rec)
  {
    const [p] = runSchedule([mk('neu', { traits: ['neurotic'] })]);
    assertExactSchedule(p.schedule,
      [1,1,1,1,1,3,3,3,2,2,2,2,2,2,2,2,0,0,0,0,0,1,1,1],
      'TEMP-C-011');
    total++; if (scheduleCounts(p.schedule).rec !== 3) fail('TEMP-C-011 rec count');
  }

  // TEMP-C-012: Depressive + Neurotic (4 rec, stacking)
  {
    const [p] = runSchedule([mk('dn', { traits: ['depressive', 'neurotic'] })]);
    assertExactSchedule(p.schedule,
      [1,1,1,1,1,3,3,3,3,2,2,2,2,2,2,2,2,0,0,0,0,1,1,1],
      'TEMP-C-012');
    total++; if (scheduleCounts(p.schedule).rec !== 4) fail('TEMP-C-012 rec count');
  }

  // TEMP-C-013: Ascetic (1 rec)
  {
    const [p] = runSchedule([mk('asc', { traits: ['ascetic'] })]);
    assertExactSchedule(p.schedule,
      [1,1,1,1,1,3,2,2,2,2,2,2,2,2,0,0,0,0,0,0,0,1,1,1],
      'TEMP-C-013');
    total++; if (scheduleCounts(p.schedule).rec !== 1) fail('TEMP-C-013 rec count');
  }

  // TEMP-C-014: Child (age 8, 6 work, 4 rec)
  {
    const [p] = runSchedule([mk('ch', { bioAge: 8 })]);
    assertExactSchedule(p.schedule,
      [1,1,1,1,1,3,3,3,3,2,2,2,2,2,2,0,0,0,0,0,0,1,1,1],
      'TEMP-C-014');
    const c = scheduleCounts(p.schedule);
    total++; if (c.work !== 6) fail('TEMP-C-014 work count');
    total++; if (c.rec !== 4) fail('TEMP-C-014 rec count');
  }

  // TEMP-C-015: Baby (age 1, free schedule for needs)
  {
    const [p] = runSchedule([mk('bb', { bioAge: 1 })]);
    assertExactSchedule(p.schedule,
      [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
      'TEMP-C-015');
    const c = scheduleCounts(p.schedule);
    total++; if (c.sleep !== 0) fail('TEMP-C-015 sleep count');
    total++; if (c.work !== 0) fail('TEMP-C-015 work count');
    total++; if (c.rec !== 0) fail('TEMP-C-015 rec count');
  }

  // ======================================================================
  // TEMPORAL COVERAGE + RESILIENCE CORPUS: TEMP-C-016 through TEMP-C-024
  // Freezes calculateTemporalCoverage() and analyzeTemporalResilience().
  // ======================================================================

  const docJob = JOBS.find(j => j.id === 'doctoring');
  const ffJob = JOBS.find(j => j.id === 'firefight');
  const vanillaSched = [0,0,0,0,0,3,3,2,2,2,2,2,2,2,2,1,1,1,1,1,1,1,1,0];

  function coverageCounts(coverage) {
    const c = { gap: 0, fragile: 0, healthy: 0 };
    coverage.forEach(h => c[h.status]++);
    return c;
  }

  function coverageStatuses(coverage) {
    return coverage.map(h => h.status);
  }

  // TEMP-C-016: Single doctor, vanilla schedule -> fragile during awake, gap during sleep
  {
    const doc1 = mk('doc1', { skills: { medicine: 10 }, schedule: vanillaSched.slice() });
    const schedMap = { doc1: doc1.schedule };
    const coverage = JSON.parse(JSON.stringify(
      Engine.calculateTemporalCoverage([doc1], schedMap, docJob)
    ));
    const st = coverageStatuses(coverage);
    const expected = [
      'fragile','fragile','fragile','fragile','fragile','fragile','fragile','fragile',
      'fragile','fragile','fragile','fragile','fragile','fragile','fragile',
      'gap','gap','gap','gap','gap','gap','gap','gap','fragile'
    ];
    total++;
    if (JSON.stringify(st) !== JSON.stringify(expected)) fail('TEMP-C-016 status array');
    const c = coverageCounts(coverage);
    total++; if (c.gap !== 8) fail('TEMP-C-016 gap=8');
    total++; if (c.fragile !== 16) fail('TEMP-C-016 fragile=16');
    total++; if (c.healthy !== 0) fail('TEMP-C-016 healthy=0');
    total++; if (coverage[0].capablePawns[0].inferredAwake !== false) fail('TEMP-C-016 inferredAwake=false');
  }

  // TEMP-C-017: Two doctors, same schedule -> healthy during awake, gap during sleep
  {
    const doc1 = mk('doc1', { skills: { medicine: 10 }, schedule: vanillaSched.slice() });
    const doc2 = mk('doc2', { skills: { medicine: 8 }, schedule: vanillaSched.slice() });
    const schedMap = { doc1: doc1.schedule, doc2: doc2.schedule };
    const coverage = JSON.parse(JSON.stringify(
      Engine.calculateTemporalCoverage([doc1, doc2], schedMap, docJob)
    ));
    const c = coverageCounts(coverage);
    total++; if (c.gap !== 8) fail('TEMP-C-017 gap=8');
    total++; if (c.fragile !== 0) fail('TEMP-C-017 fragile=0');
    total++; if (c.healthy !== 16) fail('TEMP-C-017 healthy=16');
  }

  // TEMP-C-018: No capable doctor (incapable of caring) -> 24 gap
  {
    const p = mk('p1', { incapable: ['caring'], schedule: vanillaSched.slice() });
    const schedMap = { p1: p.schedule };
    const coverage = JSON.parse(JSON.stringify(
      Engine.calculateTemporalCoverage([p], schedMap, docJob)
    ));
    const c = coverageCounts(coverage);
    total++; if (c.gap !== 24) fail('TEMP-C-018 gap=24');
    total++; if (c.fragile !== 0) fail('TEMP-C-018 fragile=0');
    total++; if (c.healthy !== 0) fail('TEMP-C-018 healthy=0');
  }

  // TEMP-C-019: Single firefighter, vanilla schedule -> fragile/gap
  {
    const ff1 = mk('ff1', { schedule: vanillaSched.slice() });
    const schedMap = { ff1: ff1.schedule };
    const coverage = JSON.parse(JSON.stringify(
      Engine.calculateTemporalCoverage([ff1], schedMap, ffJob)
    ));
    const c = coverageCounts(coverage);
    total++; if (c.gap !== 8) fail('TEMP-C-019 gap=8');
    total++; if (c.fragile !== 16) fail('TEMP-C-019 fragile=16');
    total++; if (c.healthy !== 0) fail('TEMP-C-019 healthy=0');
  }

  // TEMP-C-020: Two firefighters, same schedule -> healthy/gap
  {
    const ff1 = mk('ff1', { schedule: vanillaSched.slice() });
    const ff2 = mk('ff2', { schedule: vanillaSched.slice() });
    const schedMap = { ff1: ff1.schedule, ff2: ff2.schedule };
    const coverage = JSON.parse(JSON.stringify(
      Engine.calculateTemporalCoverage([ff1, ff2], schedMap, ffJob)
    ));
    const c = coverageCounts(coverage);
    total++; if (c.gap !== 8) fail('TEMP-C-020 gap=8');
    total++; if (c.fragile !== 0) fail('TEMP-C-020 fragile=0');
    total++; if (c.healthy !== 16) fail('TEMP-C-020 healthy=16');
  }

  // TEMP-C-021: Missing schedule -> inferredAwake, 24 fragile
  {
    const doc1 = mk('doc1', { skills: { medicine: 10 }, schedule: vanillaSched.slice() });
    const schedMap = {};
    const coverage = JSON.parse(JSON.stringify(
      Engine.calculateTemporalCoverage([doc1], schedMap, docJob)
    ));
    const c = coverageCounts(coverage);
    total++; if (c.fragile !== 24) fail('TEMP-C-021 fragile=24');
    total++; if (c.gap !== 0) fail('TEMP-C-021 gap=0');
    total++; if (!coverage[0].capablePawns[0].inferredAwake) fail('TEMP-C-021 inferredAwake=true');
    total++; if (!coverage[17].capablePawns[0].inferredAwake) fail('TEMP-C-021 sleep-hour inferredAwake=true');
  }

  // TEMP-C-022: Downed pawn excluded -> 24 gap
  {
    const doc1 = mk('doc1', { skills: { medicine: 10 }, downed: true, schedule: vanillaSched.slice() });
    const schedMap = { doc1: doc1.schedule };
    const coverage = JSON.parse(JSON.stringify(
      Engine.calculateTemporalCoverage([doc1], schedMap, docJob)
    ));
    const c = coverageCounts(coverage);
    total++; if (c.gap !== 24) fail('TEMP-C-022 gap=24');
  }

  // TEMP-C-023: analyzeTemporalResilience - single doc + single ff
  {
    const doc1 = mk('doc1', { skills: { medicine: 10 }, schedule: vanillaSched.slice() });
    const ff1 = mk('ff1', { schedule: vanillaSched.slice() });
    const res = JSON.parse(JSON.stringify(
      Engine.analyzeTemporalResilience([doc1, ff1], JOBS, null)
    ));
    total++; if (res.jobs.length !== 2) fail('TEMP-C-023 jobs.length=2');
    total++; if (res.gaps !== 16) fail('TEMP-C-023 gaps=16');
    total++; if (res.fragileHours !== 0) fail('TEMP-C-023 fragileHours=0');
    const ffRes = res.jobs.find(j => j.jobId === 'firefight');
    const docRes = res.jobs.find(j => j.jobId === 'doctoring');
    total++; if (!ffRes) fail('TEMP-C-023 has firefight');
    total++; if (!docRes) fail('TEMP-C-023 has doctoring');
    if (ffRes) {
      total++; if (ffRes.gapHours.length !== 8) fail('TEMP-C-023 ff gap=8');
      total++; if (ffRes.healthyHours !== 16) fail('TEMP-C-023 ff healthy=16');
      total++;
      if (JSON.stringify(ffRes.gapHours) !== JSON.stringify([15,16,17,18,19,20,21,22]))
        fail('TEMP-C-023 ff gapHours');
    }
    if (docRes) {
      total++; if (docRes.gapHours.length !== 8) fail('TEMP-C-023 doc gap=8');
      total++; if (docRes.healthyHours !== 16) fail('TEMP-C-023 doc healthy=16');
    }
  }

  // TEMP-C-024: analyzeTemporalResilience - downed doc excluded
  {
    const doc1 = mk('doc1', { skills: { medicine: 10 }, downed: true, schedule: vanillaSched.slice() });
    const ff1 = mk('ff1', { schedule: vanillaSched.slice() });
    const res = JSON.parse(JSON.stringify(
      Engine.analyzeTemporalResilience([doc1, ff1], JOBS, null)
    ));
    total++; if (res.gaps !== 16) fail('TEMP-C-024 gaps=16');
    total++; if (res.fragileHours !== 32) fail('TEMP-C-024 fragileHours=32');
    const ffRes = res.jobs.find(j => j.jobId === 'firefight');
    if (ffRes) {
      total++; if (ffRes.gapHours.length !== 8) fail('TEMP-C-024 ff gap=8');
      total++; if (ffRes.fragileHours.length !== 16) fail('TEMP-C-024 ff fragile=16');
    }
  }

  return { name: 'capability corpus (C1 freeze)', failures, total };
};
