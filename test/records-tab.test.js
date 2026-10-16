const { loadScripts } = require('./_harness');

module.exports = async function run() {
  let total = 0, failures = 0;
  const eq = (name, actual, expected = true) => {
    total++;
    if (!Object.is(actual, expected)) {
      failures++;
      console.log(`  FAIL ${name}: ${actual} != ${expected}`);
    }
  };
  const panel = { innerHTML: '' };
  const ctx = loadScripts(['data.js', 'app-save.js', 'app-tabs.js'], {
    App: { state: { pawns: [] }, allJobs: [], _defLabel: () => null,
      _defLabelOrHumanize: x => x, mapSkillDefToId: x => x,
      _invalidateBsCache() {}, toast() {}, triggerAutoSave() {}, renderAll() {}, _renderTabView() {} },
    document: { getElementById: id => id === 'view-records' ? panel : null },
    window: { overlay: { readSaveFile: async () => ({}) } },
  });
  const app = ctx.App;
  const rec = (kills, research = 0) => '<records><records><vals>'
    + Array.from({ length: 43 }, (_, i) => `<li>${i === 0 ? kills : i === 34 ? research : 0}</li>`).join('')
    + '</vals></records></records>';
  const pawn = (id, body, tag = 'thing') => `<${tag} Class="Pawn"><def>Human</def><id>Human${id}</id>`
    + `<faction>Faction_1</faction><kindDef>Colonist</kindDef><name><nick>Pawn${id}</nick></name>`
    + '<story><traits><allTraits /></traits></story><skills><skills /></skills>' + body + `</${tag}>`;
  const carry = body => '<carryTracker><innerContainer><innerList>' + body + '</innerList></innerContainer></carryTracker>';
  const save = body => '<savegame><meta><gameVersion>1.6.4871</gameVersion></meta><game>'
    + '<playerFaction><factionDef>PlayerColony</factionDef></playerFaction>'
    + '<allFactions><li><def>PlayerColony</def><name>Test colony</name><loadID>1</loadID></li></allFactions>'
    + '<maps><li><things>' + body + '</things></li></maps></game></savegame>';

  const parsed = await app.parseSaveFile(save(pawn(1, carry(pawn(2, rec(99), 'li')) + rec(3, 12.5))));
  const owner = parsed.pawns.find(p => p.loadID === 'Thing_Human1');
  eq('carrier retains own kills', owner.records.Kills, 3);
  eq('carrier retains own research', owner.records.ResearchPointsResearched, 12.5);
  eq('carried pawn retains own kills', parsed.pawns.find(p => p.loadID === 'Thing_Human2').records.Kills, 99);
  eq('missing owner records never borrowed', app._parsePawnRecords(pawn(1, carry(pawn(2, rec(99), 'li')))), null);
  eq('nested corpse records never borrowed', app._parsePawnRecords(pawn(1, carry('<thing Class="Corpse"><innerPawn>'
    + pawn(2, rec(99), 'li') + '</innerPawn></thing>') + rec(4))).Kills, 4);
  eq('comment records ignored', app._parsePawnRecords(pawn(1, '<!-- ' + rec(90) + ' -->' + rec(5))).Kills, 5);
  eq('zero owner records win over nested records', app._parsePawnRecords(pawn(1, carry(pawn(2, rec(99), 'li')) + rec(0))).Kills, 0);
  eq('no tracker means unavailable', app._parsePawnRecords(pawn(1, '')), null);
  eq('null tracker means unavailable', app._parsePawnRecords(pawn(1, '<records IsNull="True" />')), null);
  eq('missing vals means unavailable', app._parsePawnRecords(pawn(1, '<records><records /></records>')), null);
  const empty = app._parsePawnRecords(pawn(1, '<records><records><vals /></records></records>'));
  eq('empty DefMap retains valid zeros', empty.Kills, 0);
  eq('empty DefMap retains supported columns', Object.keys(empty).length, 43);
  const placeholders = app._parsePawnRecords(pawn(1, '<records><records><vals><li/><li>7</li></vals></records></records>'));
  eq('empty li retains index', placeholders.Kills, 0);
  eq('following li is not shifted', placeholders.KillsHumanlikes, 7);
  const allZero = await app.parseSaveFile(save(pawn(1, rec(0))));
  app.state.pawns = allZero.pawns;
  app.renderRecords();
  eq('zero pawn retained by parser', allZero.pawns[0].records.Kills, 0);
  eq('zero colony renders table', panel.innerHTML.includes('class="records-table"'));
  eq('zero colony does not request another import', !panel.innerHTML.includes('.rws import'));
  app.state.pawns = [...allZero.pawns, { id: 'positive', name: 'Positive', records: { Kills: 2 } }];
  app.renderRecords();
  eq('zero pawn remains beside nonzero pawn', panel.innerHTML.includes('<td>Pawn1</td>'));

  // Exercise the actual save refresh entry point with an in-memory save response.
  const existing = { ...owner, id: 'p1', records: { Kills: 10 } };
  app.state = { pawns: [existing] };
  app._lastSaveFilePath = 'records-test.rws';
  app._applyRaidFromSave = () => {};
  for (const [label, body, expected] of [['zero', rec(0), 0], ['missing', '', null], ['new nonzero', rec(8), 8]]) {
    app._readSaveText = async () => save(pawn(1, body));
    await app.refreshSaveFile();
    eq(label + ' snapshot replaces old totals', existing.records && existing.records.Kills, expected);
  }

  app.state = { pawns: [{ id: 'a', name: 'Alice', records: {
    ResearchPointsResearched: '12.5', Kills: '10', ModRecord: '3.75', DamageDealt: 'bad',
    DamageTaken: Infinity, TimesOnFire: {}, TimesInMentalState: true,
  } }] };
  app._normalizeLoadedState();
  const values = app.state.pawns[0].records;
  eq('float string normalised', values.ResearchPointsResearched, 12.5);
  eq('integer string normalised', values.Kills, 10);
  eq('unknown record key preserved', values.ModRecord, 3.75);
  for (const key of ['DamageDealt', 'DamageTaken', 'TimesOnFire', 'TimesInMentalState']) {
    eq(key + ' malformed value normalised', values[key], 0);
  }
  app.renderRecords();
  eq('normalised research renders decimal', panel.innerHTML.includes('>12.5</td>'));

  // Renderer also protects callers that have not passed through normalisation.
  app.state.pawns = [{ id: 'z', name: 'Zoe', records: { ResearchPointsResearched: '2.5' } },
    { id: 'a', name: 'Alice', records: { ResearchPointsResearched: '12.5' } }];
  app._recordsSort = undefined;
  app.renderRecords();
  const names = () => [...panel.innerHTML.matchAll(/<tr><td>([^<]+)/g)].map(m => m[1]).join(',');
  eq('initial alphabetical row order', names(), 'Alice,Zoe');
  eq('initial alphabetical option matches rows', panel.innerHTML.includes('value="name|asc" selected'));
  eq('initial name header indicates direction', panel.innerHTML.includes('Colonist ▲'));
  eq('sorting does not mutate colony order', app.state.pawns[0].name, 'Zoe');
  app.sortRecords('name');
  eq('first header click reverses default', names(), 'Zoe,Alice');
  app.sortRecordsPreset('ResearchPointsResearched|desc');
  eq('numeric strings sorted numerically', names(), 'Alice,Zoe');
  app._recordsHighlight = true;
  app.renderRecords();
  eq('numeric strings highlight maximum', panel.innerHTML.includes('class="records-high">12.5'));
  eq('numeric strings highlight minimum', panel.innerHTML.includes('class="records-low">2.5'));
  app.setRecordsSearch('zo');
  eq('search retains requested sort', names(), 'Zoe');
  app.setRecordsSearch('');
  for (const bad of ['oops', Infinity, NaN, {}, [], true, null]) {
    app.state.pawns = [{ id: 'bad', name: 'Bad', records: { ResearchPointsResearched: bad } }];
    app.renderRecords();
    eq('invalid float renders without non-finite text', !/NaN|Infinity|\[object Object\]/.test(panel.innerHTML));
  }
  return { name: 'records tab regressions', total, failures };
};
