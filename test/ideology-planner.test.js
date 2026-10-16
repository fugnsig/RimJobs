const vm = require('vm');
const { loadScripts } = require('./_harness');
const { DOMParserShim } = require('./_xml-dom-shim');

module.exports = async function run() {
  let total = 0, failures = 0;
  const check = (label, condition) => {
    total++;
    if (!condition) { failures++; console.log('  FAIL', label); }
  };
  const container = { innerHTML: '', contains: () => true };
  const ctx = loadScripts(['data.js', 'app.js', 'app-tabs.js', 'app-save.js'], {
    DOMParser: DOMParserShim,
    document: { addEventListener() {}, getElementById: id => id === 'view-ideo' ? container : null },
    window: { innerWidth: 1300, addEventListener() {} },
    localStorage: { getItem: () => null }, requestAnimationFrame() {},
  });
  const A = ctx.App;
  A._importNotice = () => '';
  A.triggerAutoSave = () => {};
  A.toast = () => {};
  A._defLabel = () => null;
  A._defLabelOrHumanize = s => s;
  const { data, memes, precepts, rituals, parseMemes, parseRituals } = vm.runInContext(
    '({data:IdeologyData,memes:IDEO_MEMES,precepts:IDEO_PRECEPT_DEFS,rituals:IDEO_RITUALS,parseMemes:parseMemesFromXML,parseRituals:parseRitualsFromXML})', ctx);
  const reset = () => {
    A.state.ideology = { name: '', memes: [], precepts: {}, rituals: [] };
    A.state.customMemes = {}; A.state.customRituals = {}; A._ideoFxCache = null;
  };
  const fixture = (attributes = '', reference = 'Ideo_20') => `<savegame><meta><gameVersion>1.6.4871</gameVersion></meta><game>
    <playerFaction><factionDef>FixturePlayer</factionDef></playerFaction>
    <allFactions><li><def>OtherFaction</def><name>Other</name><loadID>1</loadID><ideos><primaryIdeo>Ideo_10</primaryIdeo></ideos></li>
      <li><def>FixturePlayer</def><name>Player colony</name><loadID>2</loadID>
        <relations><li><other>Faction_1</other><primaryIdeo>Ideo_10</primaryIdeo></li></relations>
        <ideos><primaryIdeo>${reference}</primaryIdeo></ideos></li></allFactions>
    <ideoManager><ideos>
      <li${attributes}><id>10</id><name>Other faith</name><memes><li>Individualist</li></memes></li>
      <li${attributes}><foundation><deities><li><name>Nested deity</name></li></deities></foundation>
        <id>20</id><name>Player faith</name><fluid>True</fluid><description>&lt;color=#D09B61FF&gt;Space King&lt;/color&gt; taught us.</description>
        <memes><li>Structure_TheistEmbodied</li><li>Tunneler</li></memes><precepts>
          <li Class="Precept"><def>Cannibalism_Abhorrent</def><tipLabelOverride>Custom label</tipLabelOverride></li>
          <li Class="Precept_Role"><def>IdeoRole_Leader</def><chosenPawn><li><def>NotASeparatePrecept</def></li></chosenPawn></li>
          <li Class="Precept"><def>Fixture_UnknownOption</def></li>
          <li Class="Precept_Ritual"><def>Funeral</def><name>Last ritual</name></li>
        </precepts></li></ideos></ideoManager></game></savegame>`;
  for (const attributes of ['', ' Class="Ideo"']) {
    const parsed = await A.parseSaveFile(fixture(attributes));
    check('player ideology follows faction primary reference: ' + attributes,
      parsed.meta.ideology.id === 'Ideo_20' && parsed.meta.ideology.name === 'Player faith');
    check('browser and planner share one complete parsed record',
      parsed.meta.ideology === parsed.meta.allIdeologies.find(i => i.id === 'Ideo_20')
      && parsed.meta.ideology.precepts.length === 4 && parsed.meta.ideology.rituals[0].def === 'Funeral');
    check('fluid flag comes from the selected ideology', parsed.meta.ideology.type === 'fluid');
    reset();
    A.state.ideology = { memes: ['cannibal'], precepts: { execution: 'required', research: 'extremely_slow' },
      rituals: ['dance_party'], narrative: 'Old narrative', type: 'fixed' };
    A._applyIdeoFromSave(parsed.meta.ideology);
    check('replacement does not retain old precepts or rituals',
      !A.state.ideology.precepts.execution && !A.state.ideology.precepts.research
      && A.state.ideology.rituals.join() === 'funeral');
    check('imported narrative strips Unity formatting tags but keeps their text',
      A.state.ideology.narrative === 'Space King taught us.');
    check('exact vanilla identities map independently of custom labels',
      A.state.ideology.memes.join() === 'structure_theistEmbodied,tunneler'
      && A.state.ideology.precepts.cannibalism === 'abhorrent' && Object.keys(A.state.customMemes).length === 0);
    check('unrepresented precepts are preserved separately, not guessed',
      A.state.ideology.unmappedPrecepts.length === 1 && A.state.ideology.unmappedPrecepts[0].def === 'Fixture_UnknownOption');
    A.renderIdeology();
    check('unsupported imported precepts remain visible', container.innerHTML.includes('Fixture_UnknownOption'));
  }
  const missing = await A.parseSaveFile(fixture('', 'Ideo_999'));
  check('unknown reference never falls back to another faction', missing.meta.ideology.memes.length === 0);
  A._applyIdeoFromSave({ name: 'Empty faith', memes: [], precepts: [], rituals: [] });
  check('empty replacement clears all previous selections and narrative',
    !A.state.ideology.memes.length && !A.state.ideology.rituals.length && !A.state.ideology.narrative
    && Object.keys(A.state.ideology.precepts).length === 0);

  for (const [defName, id] of Object.entries(data.memeDefs)) {
    check('exact meme mapping exists: ' + defName, memes.some(m => m.id === id));
  }
  for (const [defName, id] of Object.entries(data.ritualDefs)) {
    check('exact ritual mapping exists: ' + defName, rituals.some(r => r.id === id));
  }
  for (const [prefix, [id, options]] of Object.entries(data.preceptGroups)) {
    for (const [suffix, option] of Object.entries(options)) {
      const mapped = data.preceptChoice(prefix + '_' + suffix);
      check('exact precept mapping exists: ' + prefix + '_' + suffix,
        mapped.id === id && mapped.option === option && precepts.find(p => p.id === id).options.some(o => o.id === option));
    }
  }
  for (const meme of memes) {
    for (const [id, option] of Object.entries(meme.forcedPrecepts || {})) {
      check('forced option exists: ' + meme.id + '/' + id, precepts.find(p => p.id === id)?.options.some(o => o.id === option));
    }
    reset(); A.state.ideology.memes = [meme.id]; A.renderIdeology();
    const displayed = Number(container.innerHTML.match(/>Mood<\/div>\s*<div[^>]*>(.*?)<\/div>/)?.[1]);
    check('display and engine mood agree: ' + meme.id, displayed === A.getIdeoEffects().mood);
  }
  reset(); A.state.ideology.memes = ['bloodfeeding'];
  A.setIdeoPrecept('cannibalism', 'preferred');
  check('Bloodfeeding permits Preferred without the Cannibal meme', A.getIdeoPreceptState().selected.cannibalism === 'preferred');
  A.setIdeoPrecept('cannibalism', 'abhorrent');
  check('Bloodfeeding rejects an incompatible precept', A.state.ideology.precepts.cannibalism === 'preferred');
  check('required alternatives are not falsely locked', !A.getIdeoPreceptState().forcedBy.cannibalism);
  const blood = memes.find(m => m.id === 'bloodfeeding');
  blood.forcedPrecepts.organ_harvest = 'unsupported_future_option';
  check('invalid future forced choices do not lock controls', !A.getIdeoPreceptState().forcedBy.organ_harvest);
  blood.forcedPrecepts.organ_harvest = 'acceptable';

  const memeXml = '<Defs><MemeDef><defName>FixtureStructure</defName><label>Fixture structure</label><category>Structure</category></MemeDef></Defs>';
  const scanned = Object.values(parseMemes(memeXml))[0];
  const importData = { name: 'Fixture', memes: ['FixtureStructure'], precepts: [], rituals: [{ def: 'FixtureRitual', label: 'A ritual' }] };
  for (const scanFirst of [false, true]) {
    reset();
    if (scanFirst) data.mergeDefinition(A.state.customMemes, 'meme', scanned, A.state.ideology);
    A._applyIdeoFromSave(importData);
    data.mergeDefinition(A.state.customMemes, 'meme', scanned, A.state.ideology);
    A._applyIdeoFromSave(importData);
    check('scan/import order preserves one exact structure: ' + scanFirst,
      Object.keys(A.state.customMemes).length === 1 && A.state.ideology.memes[0] === scanned.id
      && A._allMemes().find(m => m.id === scanned.id).category === 'Structure');
  }
  reset();
  A.state.customMemes.mod_meme_fixturestructure = { label: 'Old scanned structure', category: 'Structure' };
  A.state.customMemes.fixture_structure = { label: 'Old imported structure' };
  A.state.ideology.memes = ['mod_meme_fixturestructure', 'fixture_structure'];
  data.mergeDefinition(A.state.customMemes, 'meme', scanned, A.state.ideology);
  check('legacy duplicate identities migrate with the selection', Object.keys(A.state.customMemes).length === 1
    && A.state.ideology.memes.join() === scanned.id);
  const ritualScan = Object.values(parseRituals('<Defs><PreceptDef><defName>FixtureRitual</defName><label>funeral</label></PreceptDef></Defs>'))[0];
  check('mod ritual sharing a vanilla label retains its identity', ritualScan && ritualScan.defName === 'FixtureRitual');
  A._applyIdeoFromSave(importData);
  data.mergeDefinition(A.state.customRituals, 'ritual', ritualScan, A.state.ideology);
  check('ritual scan/import merge is idempotent', Object.keys(A.state.customRituals).length === 1);
  check('exact custom IDs do not collapse case or punctuation',
    new Set(['AB', 'Ab', 'A-B', 'A_B'].map(d => data.customId('meme', d))).size === 4);

  reset();
  const hostileId = "review');globalThis.reviewMarker=1;//";
  A.state.customMemes[hostileId] = { label: '<b>Review</b>', impact: {}, conflicts: 'bad',
    color: '#888" data-review="marker', effects: { mood: 'invalid', workSpeed: Infinity } };
  A.state.customRituals[hostileId] = { label: '<i>Ritual</i>', description: '" data-review="marker' };
  A._normalizeLoadedState(); A.renderIdeology();
  const html = container.innerHTML;
  check('custom names are escaped as text', html.includes('&lt;b&gt;Review&lt;/b&gt;') && !html.includes('<b>Review</b>'));
  check('custom identifiers never enter executable handlers', !/onclick="[^"]*reviewMarker/.test(html)
    && !html.includes('onclick="App.toggleIdeoMeme') && !html.includes('onclick="App.toggleIdeoRitual'));
  check('custom colours cannot inject an attribute', !html.includes('data-review="marker'));
  check('non-numeric effects cannot poison totals', Number.isFinite(A.getIdeoEffects().mood));
  const originalToggle = A.toggleIdeoMeme;
  let received;
  A.toggleIdeoMeme = id => { received = id; };
  container.onclick({ target: { closest: () => ({ disabled: false, hasAttribute: () => true, dataset: { ideoMeme: hostileId } }) } });
  check('delegated click treats arbitrary identifier as data', received === hostileId && !ctx.reviewMarker);
  A.toggleIdeoMeme = originalToggle;
  check('toggle state and precept names have accessible attributes', html.includes('aria-pressed="false"') && html.includes('aria-label="Cannibalism"'));
  check('collapsible section controls expose accessible state', html.includes('data-ideo-collapse="memes"')
    && html.includes('data-ideo-collapse="precepts"') && html.includes('data-ideo-collapse="rituals"')
    && html.includes('aria-controls="ideo-memes-body"'));
  A.toggleIdeoSection('precepts');
  check('collapsing a section hides its body and updates accessibility state',
    A._ideoSectionOpen.precepts === false && container.innerHTML.includes('id="ideo-precepts-body" class="card-collapse-body collapsed"')
    && container.innerHTML.includes('data-ideo-collapse="precepts" aria-expanded="false"'));
  A.renderIdeology();
  check('collapsed section state survives ordinary rerenders',
    container.innerHTML.includes('id="ideo-precepts-body" class="card-collapse-body collapsed"'));
  A.toggleIdeoSection('precepts');
  check('collapsed sections can be expanded again', A._ideoSectionOpen.precepts === true
    && !container.innerHTML.includes('id="ideo-precepts-body" class="card-collapse-body collapsed"'));
  A.toggleIdeoSection('memes');
  check('collapsed memes reflow the paired area without an empty grid column',
    container.innerHTML.includes('ideology-memes-impact-grid memes-collapsed')
    && container.innerHTML.includes('grid-template-columns:1fr; gap:var(--gap-lg)')
    && container.innerHTML.includes('grid-template-columns:repeat(4, minmax(0, 1fr)); gap:12px'));
  A.toggleIdeoSection('memes');
  for (const value of [null, [], 3, {}, 'bad', true]) {
    reset(); A.state.customMemes.test = { label: value, impact: value, effects: value, conflicts: value };
    A.state.ideology.memes = ['test'];
    A._normalizeLoadedState();
    try { A.renderIdeology(); check('malformed catalogue fields render safely: ' + JSON.stringify(value), Number.isFinite(A.getIdeoEffects().mood)); }
    catch (_) { check('malformed catalogue fields render safely: ' + JSON.stringify(value), false); }
  }
  return { name: 'Ideology planner import, identities, effects and safe controls', total, failures };
};
