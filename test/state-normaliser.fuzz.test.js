/**
 * State-normaliser fuzz test.
 * Drives App._normalizeLoadedState (the load/upgrade path for saved projects)
 * against deeply corrupt / wrong-typed / legacy-shaped state and asserts it
 * always coerces to a well-formed shape without throwing - and is idempotent.
 */
const { loadScripts } = require('./_harness');

function rng(seed) {
  let state = seed >>> 0;
  return function next() {
    state |= 0;
    state = (state + 0x6D2B79F5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

module.exports = function run() {
  let failures = 0, total = 0;
  const fail = (m) => { failures++; console.log('  FAIL', m); };

  const ctx = loadScripts(['data.js', 'app-save.js'], {
    App: { state: {}, _invalidateBsCache() {} },
    _safeColor: (c, f) => (typeof c === 'string' && c ? c : (f || '#000000')),
    document: undefined, window: undefined,
  });
  const normalize = ctx.App._normalizeLoadedState;
  // Per-case app objects must inherit the methods assigned onto ctx.App (e.g.
  // _coercePawn), so prototype-link rather than using a bare {state}.
  const makeApp = (state) => Object.assign(Object.create(ctx.App), { state, allJobs: [] });

  const assertWellFormed = (label, app) => {
    const s = app.state;
    const probs = [];
    if (!Array.isArray(s.pawns)) probs.push('pawns not array');
    ['customXenotypes', 'customTraits', 'customGenes', 'scannedRoles', 'customBuildings', 'customBackstories',
      'blueprints', 'roomLabels', 'prefabs', 'stamps', 'customMemes', 'customRituals'].forEach(k => {
      if (!s[k] || typeof s[k] !== 'object' || Array.isArray(s[k])) probs.push(`${k} not object-map`);
      else if (Object.values(s[k]).some(v => !v || typeof v !== 'object' || Array.isArray(v))) probs.push(`${k} has non-record value`);
    });
    ['customJobs', 'customMaterials', 'customBiomes', 'weapons', 'apparel', 'notes', 'timeline',
      'savedIdeologies', 'manualRelations', 'ghostPawns', 'traitCatalog', 'hediffCatalog',
      'relationCatalog', 'passionCatalog', 'materials', 'savedLoadouts'].forEach(k => {
      if (!Array.isArray(s[k])) probs.push(`${k} not array`);
      else if (s[k].some(v => !v || typeof v !== 'object' || Array.isArray(v))) probs.push(`${k} has non-record entry`);
    });
    ['defSources', 'geneColors', 'catLabels', 'precepts', 'settings', 'loadout', 'loadoutB', 'comparisonData'].forEach(k => {
      if (!s[k] || typeof s[k] !== 'object' || Array.isArray(s[k])) probs.push(`${k} not object`);
    });
    if (!Number.isFinite(s.uiScroll) || s.uiScroll < 0) probs.push('uiScroll not non-negative number');
    if (!['torso', 'head', 'arms', 'hands', 'legs', 'feet'].includes(s.loadoutCoverageRegion)) probs.push('loadoutCoverageRegion invalid');
    if ('belt2' in s.loadout || 'belt2' in s.loadoutB) probs.push('legacy second belt survived');
    ['targetSharp', 'targetBlunt'].forEach(key => {
      if (!Number.isFinite(s.comparisonData[key]) || s.comparisonData[key] < 0 || s.comparisonData[key] > 200) probs.push(`comparisonData.${key} invalid`);
    });
    s.weapons.forEach((w, i) => {
      if (typeof w.id !== 'string' || typeof w.name !== 'string') probs.push(`weapon${i} identity malformed`);
      ['damage', 'cooldown', 'ap', 'mass'].forEach(key => { if (!Number.isFinite(w[key])) probs.push(`weapon${i}.${key} non-finite`); });
    });
    s.apparel.forEach((a, i) => {
      if (typeof a.id !== 'string' || typeof a.name !== 'string') probs.push(`apparel${i} identity malformed`);
      if (!Array.isArray(a.coverage)) probs.push(`apparel${i}.coverage malformed`);
      ['armorSharp', 'armorBlunt', 'armorHeat', 'mass'].forEach(key => { if (!Number.isFinite(a[key])) probs.push(`apparel${i}.${key} non-finite`); });
    });
    const noteIds = new Set();
    s.notes.forEach((note, i) => {
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(note.id) || noteIds.has(note.id)) probs.push(`note${i}.id unsafe`);
      noteIds.add(note.id);
      if (typeof note.title !== 'string' || typeof note.body !== 'string') probs.push(`note${i} text malformed`);
      if (!['default', 'amber', 'green', 'red', 'blue', 'purple'].includes(note.color)) probs.push(`note${i}.color invalid`);
      if (typeof note.pinned !== 'boolean' || !Number.isFinite(note.ts)) probs.push(`note${i} metadata malformed`);
    });
    const eventIds = new Set();
    s.timeline.forEach((event, i) => {
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(event.id) || eventIds.has(event.id)) probs.push(`event${i}.id unsafe`);
      eventIds.add(event.id);
      if (typeof event.title !== 'string' || typeof event.description !== 'string') probs.push(`event${i} text malformed`);
      if (!['raid', 'recruit', 'death', 'build', 'milestone', 'trade', 'custom'].includes(event.category)) probs.push(`event${i}.category invalid`);
      if (!Number.isInteger(event.year) || event.year < 1 || event.year > 99999
        || !Number.isInteger(event.quadrum) || event.quadrum < 1 || event.quadrum > 4
        || !Number.isInteger(event.day) || event.day < 1 || event.day > 15
        || !Number.isFinite(event.ts)) probs.push(`event${i} date malformed`);
    });
    if (!Number.isInteger(s.settings.manualPriorityMax)
      || s.settings.manualPriorityMax < 4 || s.settings.manualPriorityMax > 9) probs.push('settings.manualPriorityMax out of range');
    if (typeof s.settings.colourBlindMode !== 'boolean') probs.push('settings.colourBlindMode not boolean');
    if (typeof s.settings.dyslexiaFontMode !== 'boolean') probs.push('settings.dyslexiaFontMode not boolean');
    if (!Number.isFinite(s.settings.windowOpacity)
      || s.settings.windowOpacity < 0.3 || s.settings.windowOpacity > 1) probs.push('settings.windowOpacity out of range');
    if (typeof s.settings.transparencyLocked !== 'boolean') probs.push('settings.transparencyLocked not boolean');
    if (typeof s.settings.strategicFocusId !== 'string') probs.push('settings.strategicFocusId not string');
    if (!['normal', 'strong'].includes(s.settings.strategicFocusStrength)) probs.push('settings.strategicFocusStrength invalid');
    ['shiftTypes', 'shiftColors', 'deletedMaterials', 'deletedPresetBuildings', 'deletedPresetBiomes'].forEach(k => {
      if (!Array.isArray(s[k])) probs.push(`${k} not array`);
    });
    if (!s.raid || typeof s.raid !== 'object' || Array.isArray(s.raid)) probs.push('raid not object');
    else if (!Array.isArray(s.raid.customStorytellers)
      || s.raid.customStorytellers.some(v => !v || typeof v !== 'object' || Array.isArray(v))) probs.push('raid.customStorytellers malformed');
    if (!s.priorities || typeof s.priorities !== 'object' || Array.isArray(s.priorities)) probs.push('priorities not object-map');
    else if (Object.values(s.priorities).some(v => !v || typeof v !== 'object' || Array.isArray(v))) probs.push('priorities has non-record value');
    if (!s.ideology || typeof s.ideology !== 'object' || Array.isArray(s.ideology)) probs.push('ideology not object');
    else {
      if (!Array.isArray(s.ideology.memes)) probs.push('ideology.memes not array');
      if (!s.ideology.precepts || typeof s.ideology.precepts !== 'object') probs.push('ideology.precepts not object');
    }
    (Array.isArray(s.pawns) ? s.pawns : []).forEach((p, i) => {
      if (typeof p.name !== 'string') probs.push(`pawn${i}.name ${typeof p.name}`);
      if (typeof p.id !== 'string') probs.push(`pawn${i}.id ${typeof p.id}`);
      if (!p.skills || typeof p.skills !== 'object' || Array.isArray(p.skills)) probs.push(`pawn${i}.skills`);
      if (!p.passions || typeof p.passions !== 'object' || Array.isArray(p.passions)) probs.push(`pawn${i}.passions`);
      if (typeof p.role !== 'string') probs.push(`pawn${i}.role ${typeof p.role}`);
      if (!['save', 'user'].includes(p.roleSource)) probs.push(`pawn${i}.roleSource ${p.roleSource}`);
      if (typeof p.saveRoleDef !== 'string') probs.push(`pawn${i}.saveRoleDef ${typeof p.saveRoleDef}`);
      if (typeof p.saveRoleName !== 'string') probs.push(`pawn${i}.saveRoleName ${typeof p.saveRoleName}`);
      ['traits', 'incapable', 'wornApparel', 'health', 'relations', 'geneDefIds', 'schedule'].forEach(k => {
        if (!Array.isArray(p[k])) probs.push(`pawn${i}.${k} not array`);
      });
      if (Array.isArray(p.schedule)) {
        if (p.schedule.length !== 24) probs.push(`pawn${i}.schedule len=${p.schedule.length}`);
        p.schedule.forEach((v, h) => { if (!Number.isInteger(v) || v < 0 || v > 3) probs.push(`pawn${i}.sched h${h}=${v}`); });
      }
    });
    if (probs.length) fail(`[${label}] ${probs.slice(0, 8).join(' | ')}`);
  };

  const run1 = (label, state) => {
    total++;
    const app = makeApp(state);
    try { normalize.call(app); }
    catch (e) { return fail(`[${label}] threw: ${e.message}`); }
    assertWellFormed(label, app);
    // idempotency: a second pass must not throw or change validity
    try { normalize.call(app); } catch (e) { return fail(`[${label}] threw on 2nd pass: ${e.message}`); }
    assertWellFormed(label + '(2x)', app);
    return app;
  };

  const apply1 = (label, data) => {
    total++;
    const app = makeApp({
      pawns: [], priorities: {}, customXenotypes: {}, customTraits: {}, customGenes: {},
      customJobs: [], ideology: { memes: [], precepts: {} }, raid: {}, settings: {},
    });
    try { ctx.App._applyLoadedData.call(app, data); }
    catch (e) { return fail(`[${label}] load threw: ${e.message}`); }
    assertWellFormed(label, app);
    return app;
  };

  run1('empty', {});
  run1('all-null', {
    pawns: null, customJobs: null, customXenotypes: null, customTraits: null,
    customGenes: null, ideology: null, weapons: null, apparel: null, notes: null,
  });
  run1('wrong-types', {
    pawns: 'not-an-array', customJobs: {}, customXenotypes: [], customTraits: [],
    ideology: 'fixed', weapons: 42, apparel: true,
  });
  run1('corrupt-pawns', {
    pawns: [
      { /* empty pawn */ },
      { id: 5, name: null, skills: 'x', traits: 'y', schedule: [1, 2, NaN, 'x'] },
      { id: 'p3', name: 'OK', schedule: null },
      { id: 'p4', name: 'Long'.repeat(1000), schedule: Array(40).fill(9), incapable: 'nope', wornApparel: {} },
      null,
    ].filter(Boolean),
  });
  run1('legacy-shell-layer', {
    pawns: [{ id: 'a', name: 'A' }],
    apparel: [{ layer: 'shell', name: 'Flak' }, { layer: 'outer', name: 'Duster' }],
  });
  const gearMigration = run1('hostile-armoury-state', {
    pawns: [],
    weapons: [{ id: "bad');run()", name: 7, damage: 'nope' }, { id: "bad');run()", name: 'Duplicate' }],
    apparel: [{ id: 9, name: null, type: 'utility', layer: 'shell', coverage: {}, statOffsets: { moveSpeed: '0.2', bad: 'x' } }],
    loadout: { belt2: 'legacy-utility' },
    loadoutB: { belt: 'kept', belt2: 'discarded' },
    loadoutCoverageRegion: 'brain',
    comparisonData: { targetSharp: Infinity, targetBlunt: -50 },
  });
  total++;
  if (gearMigration.state.loadout.belt !== 'legacy-utility'
    || gearMigration.state.loadoutB.belt !== 'kept'
    || gearMigration.state.apparel[0].statOffsets.moveSpeed !== 0.2
    || 'bad' in gearMigration.state.apparel[0].statOffsets) {
    fail('[hostile-armoury-state] gear or single-belt migration was incorrect');
  }
  const roleMigration = run1('legacy-role-provenance', {
    pawns: [
      { id: 'imported', name: 'Imported', loadID: 'Thing_Human1', role: 'shooting' },
      { id: 'local', name: 'Local', role: 'none' },
    ],
  });
  total++;
  if (roleMigration.state.pawns[0].roleSource !== 'save'
    || roleMigration.state.pawns[1].roleSource !== 'user') {
    fail('[legacy-role-provenance] imported and local role sources were not distinguished');
  }
  run1('ideology-partial', {
    pawns: [], ideology: { memes: 'none', precepts: [], type: 0, rituals: 'x', notes: 5 },
  });
  const journalMigration = run1('hostile-journal-state', {
    pawns: [],
    notes: [
      { id: "bad');run()", title: 7, body: null, color: 'invisible', pinned: 'yes', ts: Infinity },
      { id: 'note_0', title: 'Kept', body: 'Body', color: 'purple', pinned: true, ts: 12 },
    ],
    timeline: [
      { id: '<img>', title: 9, description: {}, category: 'unknown', year: '<b>', quadrum: 99, day: -5, ts: NaN },
      { id: 'evt_0', title: 'Kept', description: '', category: 'raid', year: 5501, quadrum: 2, day: 3, ts: 10 },
    ],
  });
  total++;
  if (journalMigration.state.notes[0].id === "bad');run()"
    || journalMigration.state.notes[0].color !== 'default'
    || journalMigration.state.timeline[0].id === '<img>'
    || journalMigration.state.timeline[0].category !== 'custom') {
    fail('[hostile-journal-state] unsafe Journal fields survived normalisation');
  }

  // Seeded whole-state campaign. These shapes are all possible after hand-editing
  // a JSON export or loading damaged local state, so every collection contains a
  // mixture of valid records, nulls, scalars, arrays, and incomplete objects.
  const configuredSeed = Number.parseInt(process.env.STATE_FUZZ_SEED, 10);
  const configuredCases = Number.parseInt(process.env.STATE_FUZZ_CASES, 10);
  const random = rng(Number.isFinite(configuredSeed) ? configuredSeed : 0xA991DE);
  const caseCount = Number.isFinite(configuredCases) && configuredCases > 0 ? configuredCases : 500;
  // Return fresh containers so cases stay within JSON's value model. Shared object
  // identity cannot survive a project export and made one collection mutate another.
  const leaf = () => {
    const factories = [
      () => null, () => true, () => false, () => 0, () => -1, () => 1e300,
      () => '', () => 'text', () => '<script>', () => [], () => ({}), () => ['x']
    ];
    return factories[Math.floor(random() * factories.length)]();
  };
  const maybeObject = () => random() < 0.45 ? {
    id: leaf(), name: leaf(), label: leaf(), color: leaf(),
    skills: leaf(), passions: leaf(), passionDefs: leaf(),
    traits: leaf(), incapable: leaf(), schedule: leaf(),
    health: leaf(), relations: leaf(), wornApparel: leaf(),
    rawSkillRecords: leaf(), skillRecordCatalogue: leaf(),
  } : leaf();
  const maybeList = () => {
    if (random() < 0.25) return leaf();
    return Array.from({ length: Math.floor(random() * 8) }, maybeObject);
  };
  const maybeMap = () => {
    if (random() < 0.25) return leaf();
    const value = {};
    const count = Math.floor(random() * 6);
    for (let i = 0; i < count; i++) value['k' + i] = maybeObject();
    return value;
  };
  const maybeSettings = () => {
    const value = maybeObject();
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      value.manualPriorityMax = leaf();
      value.colourBlindMode = leaf();
      value.dyslexiaFontMode = leaf();
      value.strategicFocusId = leaf();
      value.strategicFocusStrength = leaf();
    }
    return value;
  };

  for (let i = 0; i < caseCount; i++) {
    const hostileState = {
      pawns: maybeList(), customJobs: maybeList(), customMaterials: maybeList(),
      customBiomes: maybeList(), weapons: maybeList(), apparel: maybeList(),
      notes: maybeList(), timeline: maybeList(), savedIdeologies: maybeList(),
      manualRelations: maybeList(), ghostPawns: maybeList(),
      traitCatalog: maybeList(), hediffCatalog: maybeList(), relationCatalog: maybeList(),
      passionCatalog: maybeList(), materials: maybeList(), savedLoadouts: maybeList(),
      customXenotypes: maybeMap(), customTraits: maybeMap(), customGenes: maybeMap(),
      scannedRoles: maybeMap(),
      customBuildings: maybeMap(), customBackstories: maybeMap(),
      blueprints: maybeMap(), roomLabels: maybeMap(), prefabs: maybeMap(), stamps: maybeMap(),
      customMemes: maybeMap(), customRituals: maybeMap(),
      defSources: maybeMap(), geneColors: maybeMap(), catLabels: maybeMap(), precepts: maybeMap(),
      settings: maybeSettings(), uiScroll: maybeObject(), loadout: maybeObject(), loadoutB: maybeObject(),
      shiftTypes: maybeList(), shiftColors: maybeList(),
      deletedMaterials: maybeList(), deletedPresetBuildings: maybeList(), deletedPresetBiomes: maybeList(),
      ideology: random() < 0.5 ? maybeObject() : maybeList(),
      priorities: maybeMap(), importMeta: leaf(), raid: maybeMap(),
      colonyName: leaf(), biome: leaf(), activeTab: leaf(),
    };
    const hostileJson = JSON.stringify(hostileState);
    run1('seeded-state-' + i, hostileState);
    // Exercise the actual project-load merge as well as direct normalisation.
    apply1('seeded-load-' + i, JSON.parse(hostileJson));
  }
  // verify the shell->outer migration actually happened
  total++;
  const mig = makeApp({ pawns: [], apparel: [{ layer: 'shell' }] });
  try {
    normalize.call(mig);
    if (mig.state.apparel[0].layer !== 'outer') fail('[shell-migration] layer not migrated to outer');
  } catch (e) { fail('[shell-migration] threw ' + e.message); }

  return { name: 'state normaliser fuzz', failures, total };
};
