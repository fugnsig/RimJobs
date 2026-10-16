/**
 * Save pawn membership regressions.
 * Nested pawn XML must be scoped to the pawn element so fields from its owner or
 * later map things cannot make a factionless quest subject look like a colonist.
 */
const { loadScripts } = require('./_harness');

module.exports = async function run() {
  let failures = 0, total = 0;
  const fail = (message) => { failures++; console.log('  FAIL', message); };
  const App = {
    _defLabel: () => null,
    _cleanModName: value => value,
    _defLabelOrHumanize: value => value,
    mapSkillDefToId: value => value ? String(value).toLowerCase() : value,
  };
  const ctx = loadScripts(['data.js', 'app-save.js'], {
    App, document: undefined, window: undefined,
  });

  const pawn = (id, name, faction = '') =>
    `<li Class="Pawn"><def>Human</def><id>${id}</id>${faction ? `<faction>${faction}</faction>` : ''}`
    + `<kindDef>Colonist</kindDef><name><nick>${name}</nick></name>`
    + '<story><traits><allTraits /></traits></story><skills><skills /></skills></li>';

  const save = nestedFaction => `<savegame><meta><gameVersion>1.6.4871 rev591</gameVersion></meta><game>`
    + '<playerFaction><factionDef>PlayerColony</factionDef></playerFaction>'
    + '<allFactions><li><def>PlayerColony</def><name>Test colony</name><loadID>1</loadID></li></allFactions>'
    + '<maps><li><things>'
    + '<thing Class="Pawn"><def>Human</def><id>Human1</id><faction>Faction_1</faction>'
    + '<kindDef>Colonist</kindDef><name><nick>Real colonist</nick></name>'
    + '<story><traits><allTraits /></traits></story><skills><skills /></skills></thing>'
    + '<thing Class="Building"><def>TestContainmentCasket</def><faction>Faction_1</faction>'
    + `<innerContainer><innerList>${pawn('Human2', 'Nested subject', nestedFaction)}</innerList></innerContainer></thing>`
    // This later sibling faction reproduced the field leak from the reported save.
    + '<thing Class="Building"><def>LaterBuilding</def><faction>Faction_1</faction></thing>'
    + '</things></li></maps></game></savegame>';

  const parsedFactionless = await ctx.App.parseSaveFile(save(''));
  total++;
  if (parsedFactionless.pawns.length !== 1
    || parsedFactionless.pawns[0].loadID !== 'Thing_Human1') {
    fail(`[factionless-contained-subject] parsed ${parsedFactionless.pawns.map(p => p.loadID).join(', ')}`);
  }

  // Do not solve the leak by excluding every nested pawn. A contained pawn whose
  // own XML says it belongs to the player faction remains a legitimate import.
  const parsedPlayerPawn = await ctx.App.parseSaveFile(save('Faction_1'));
  total++;
  const ids = parsedPlayerPawn.pawns.map(item => item.loadID).sort();
  if (JSON.stringify(ids) !== JSON.stringify(['Thing_Human1', 'Thing_Human2'])) {
    fail(`[player-faction-contained-pawn] parsed ${ids.join(', ')}`);
  }

  return { name: 'save pawn membership', failures, total };
};
