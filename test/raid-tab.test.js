const { loadScripts } = require('./_harness');

module.exports = async function run() {
  let total = 0, failures = 0;
  const eq = (name, actual, expected = true) => {
    total++;
    if (!Object.is(actual, expected)) { failures++; console.log(`  FAIL ${name}: ${actual} != ${expected}`); }
  };
  const elements = {};
  const ctx = loadScripts(['data.js', 'app-raid.js', 'app-save.js'], {
    App: { state: { pawns: [], settings: { showRaidEstimate: true } },
      _defLabel: () => null, _defLabelOrHumanize: x => x,
      mapSkillDefToId: x => x, toast: () => {}, triggerAutoSave: () => {} },
    document: { getElementById: id => elements[id] || null,
      body: { classList: { contains: () => true } } }, window: {},
  });
  const app = ctx.App;
  app._QUADRUMS = ['Aprimay', 'Jugust', 'Septober', 'Decembary'];
  const base = () => ({ useWealthTotal: true, wealthTotal: 400000, colonists: 6, slaves: 0,
    children: 0, animals: 0, mechs: 0, daysPassed: 50, adaptDays: 0, difficulty: 'losing',
    storyteller: 'cassandra', lastRaidDay: null, customStorytellers: [] });
  app.state.raid = base();
  eq('difficulty-weighted adaptation result', app.calculateRaidPoints().raidPoints, 6558);
  for (const [key, expected] of [['peaceful', 0.8], ['community', 0.8], ['adventure', 0.8],
    ['strive', 0.82], ['blood', 0.86], ['losing', 0.92]]) {
    app.state.raid.difficulty = key;
    eq(key + ' adaptation weighting', app.calculateRaidPoints().adaptFactor, expected);
  }

  const read = (adaptation, custom) => app._parseRaidSaveMetadata(adaptation, custom);
  eq('saved adaptation fraction', read('<watcherAdaptation><adaptDays>83.0625</adaptDays></watcherAdaptation>', '').adaptDays, 83.0625);
  eq('omitted adaptation field defaults to zero', read('<watcherAdaptation />', '').adaptDays, 0);
  eq('missing watcher stays unknown', read('', '').adaptDays, null);
  eq('invalid adaptation stays unknown', read('<watcherAdaptation><adaptDays>oops</adaptDays></watcherAdaptation>', '').adaptDays, null);
  const custom = read('', '<customDifficulty><threatScale>5</threatScale><adaptationEffectFactor>0</adaptationEffectFactor><allowBigThreats>True</allowBigThreats></customDifficulty>').customDifficulty;
  app.state.raid = { ...base(), difficulty: 'custom', customDifficulty: custom };
  eq('custom scale imported', app.calculateRaidPoints().threatScale, 5);
  eq('zero adaptation effect is respected', app.calculateRaidPoints().adaptFactor, 1);
  eq('custom points capped normally', app.calculateRaidPoints().raidPoints, 10000);
  const zeros = read('', '<customDifficulty />').customDifficulty;
  eq('Scribe default zero threat', zeros.threatScale, 0);
  eq('Scribe default zero adaptation', zeros.adaptationEffectFactor, 0);
  eq('Scribe default major threats false', zeros.allowBigThreats, false);
  app.state.raid.customDifficulty = { ...custom, threatScale: 0 };
  eq('explicit zero scale is preserved', app.calculateRaidPoints().threatScale, 0);
  for (const settings of [null, { ...custom, threatScale: null }, { ...custom, fixedWealthMode: true }]) {
    app.state.raid.customDifficulty = settings;
    eq('unsupported settings shown as unknown', app.getRaidEstimateText().pointsText, 'Unknown');
  }
  app.state.raid = { ...base(), adaptDays: null };
  eq('missing adaptation not presented as known estimate', app.getRaidEstimateText().pointsText, 'Unknown');

  const pawn = (id, extra = {}) => ({ id, name: id, bioAge: 25, ...extra });
  const roster = [pawn('adult'), pawn('child', { bioAge: 8 }), pawn('slave', { guestStatus: 'Slave' }),
    pawn('dead', { dead: true }), pawn('offmap', { ghost: true }), pawn('prisoner', { guestStatus: 'Prisoner' })];
  const population = app._raidPopulationFromPawns(roster);
  eq('adult count', population.colonists, 1);
  eq('child count', population.children, 1);
  eq('slave count', population.slaves, 1);
  const metadata = { storyteller: 'Cassandra', difficultyDef: 'Extreme', daysPassed: 50,
    adaptDays: 83.0625, raidColonyKey: 'colony-a', raidPopulation: population };
  app.state.raid = base(); app.state.pawns = [pawn('selected')];
  app._applyRaidFromSave(metadata);
  eq('adaptation applied on import', app.state.raid.adaptDays, 83.0625);
  eq('full save population used despite selection', app.state.raid.children, 1);
  eq('first import leaves last raid unknown', app.state.raid.lastRaidDay, null);
  app.markRaidOccurred();
  eq('manual marker stored', app.state.raid.lastRaidDay, 50);
  app._applyRaidFromSave({ ...metadata, daysPassed: 53 });
  eq('same colony refresh preserves marker', app.state.raid.lastRaidDay, 50);
  eq('days since manual marker', app.getRaidEstimateText().daysSinceRaid, 3);
  app._applyRaidFromSave({ ...metadata, daysPassed: 40 });
  eq('older save clears future marker', app.state.raid.lastRaidDay, null);
  app.markRaidOccurred();
  app._applyRaidFromSave({ ...metadata, raidColonyKey: 'colony-b' });
  eq('different colony clears marker', app.state.raid.lastRaidDay, null);
  app.state.raid.lastRaidDay = 30; app.state.raid.lastRaidSource = null;
  app._applyRaidFromSave({ ...metadata, raidColonyKey: 'colony-b' });
  eq('legacy fabricated marker cleared', app.state.raid.lastRaidDay, null);
  app._applyRaidFromSave({ ...metadata, difficultyDef: 'Custom', customDifficulty: custom });
  eq('custom import replaces previous preset', app.state.raid.difficulty, 'custom');
  eq('custom import uses saved scale', app.calculateRaidPoints().threatScale, 5);
  app._applyRaidFromSave({ ...metadata, difficultyDef: 'Custom' });
  eq('missing custom data does not reuse previous custom', app.getRaidEstimateText().pointsText, 'Unknown');
  app._applyRaidFromSave({ ...metadata, raidPopulation: { colonists: 0, slaves: 0, children: 0 }, daysPassed: 0 });
  eq('empty colony clears old count', app.state.raid.colonists, 0);
  eq('day zero imported', app.state.raid.daysPassed, 0);
  app.markRaidOccurred();
  eq('day zero can record raid', app.getRaidEstimateText().daysSinceRaid, 0);

  // Exercise the real XML parser, not only the metadata helper.
  const save = `<savegame><meta><gameVersion>1.6.4871</gameVersion></meta><game>
    <tickManager><ticksGame>3000000</ticksGame><gameStartAbsTick>420000</gameStartAbsTick></tickManager>
    <storyteller><def>Cassandra</def><difficulty>Custom</difficulty>
      <customDifficulty><threatScale>5</threatScale><adaptationEffectFactor>0.4</adaptationEffectFactor><allowBigThreats>True</allowBigThreats></customDifficulty>
    </storyteller><storyWatcher><watcherAdaptation><adaptDays>83.0625</adaptDays></watcherAdaptation></storyWatcher>
    <playerFaction><factionDef>PlayerColony</factionDef></playerFaction>
    <allFactions><li><def>PlayerColony</def><name>Test colony</name><loadID>1</loadID></li></allFactions>
    <maps><li><things><thing Class="Pawn"><def>Human</def><id>Human1</id><faction>Faction_1</faction>
      <kindDef>Colonist</kindDef><name><nick>Colonist</nick></name>
      <story><traits><allTraits /></traits></story><skills><skills /></skills>
    </thing></things></li></maps></game></savegame>`;
  const parsed = await app.parseSaveFile(save);
  eq('parser carries saved adaptation', parsed.meta.adaptDays, 83.0625);
  eq('parser carries custom scale', parsed.meta.customDifficulty.threatScale, 5);
  eq('parser carries whole roster count', parsed.meta.raidPopulation.colonists, 1);
  eq('parser provides stable colony identity', typeof parsed.meta.raidColonyKey, 'string');
  app._applyRaidFromSave(parsed.meta);
  eq('parsed metadata applies successfully', app.calculateRaidPoints().threatScale, 5);

  // Full panel, incremental updates and minimised toolbar agree.
  for (const id of ['raidContainer', 'raidResultPanel', 'raidEstimateToolbar']) elements[id] = { innerHTML: '', style: {} };
  for (const storyteller of ['cassandra', 'phoebe', 'randy']) {
    app.state.raid = { ...base(), storyteller };
    app.markRaidOccurred(); app.renderRaid(); app._updateRaidDisplay(); app.updateRaidToolbar();
    for (const id of Object.keys(elements)) {
      eq(storyteller + '/' + id + ' has no safety or due claim', !/\bsafe\b|Overdue|>Due</.test(elements[id].innerHTML.replace('does not establish a safe period', '')));
    }
    eq(storyteller + ' provides uncertain timing', app.getRaidEstimateText().timingText.includes(storyteller === 'randy' ? 'no guaranteed' : 'reliable'));
  }
  for (const difficulty of ['peaceful', 'custom']) {
    app.state.raid = { ...base(), difficulty, customDifficulty: { ...custom, allowBigThreats: false } };
    app.renderRaid(); app._updateRaidDisplay(); app.updateRaidToolbar();
    eq(difficulty + ' suppresses raid prediction', app.getRaidEstimateText().pointsText, 'Disabled');
    for (const id of Object.keys(elements)) eq(difficulty + '/' + id + ' says disabled', elements[id].innerHTML.includes('Raids disabled'));
  }
  app.state.raid = { ...base(), difficulty: 'custom', customDifficulty: null };
  app.renderRaid(); app._updateRaidDisplay(); app.updateRaidToolbar();
  for (const id of Object.keys(elements)) eq(id + ' renders unknown custom estimate', elements[id].innerHTML.includes('Unknown'));
  eq('custom selection visible', elements.raidContainer.innerHTML.includes('value="custom" selected'));
  return { name: 'raid tab regressions', total, failures };
};
