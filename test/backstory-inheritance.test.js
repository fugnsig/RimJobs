/** Definition ingestion through canonical permission and priority-cell display. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadScripts } = require('./_harness');
const { DOMParserShim } = require('./_xml-dom-shim');

module.exports = async function run() {
  let total = 0, failures = 0;
  const ok = (condition, label) => {
    total++;
    if (!condition) { failures++; console.log('  FAIL ' + label); }
  };
  let scanResult;
  const App = { state: { customBackstories: {}, customTraits: {}, customGenes: {}, settings: {} },
    triggerAutoSave() {}, _closeScanToast() {}, _roleDefinitionIsActive() { return true; } };
  const ctx = loadScripts(['data.js', 'app-pawns.js', 'app-editors.js',
    'capability-evidence.js', 'requirement-registry.js', 'permission-resolver.js', 'app-render.js'], {
    App, DOMParser: DOMParserShim, document: {},
    window: { overlay: { async scanTraitGeneDefs() { return scanResult; } } },
  });
  const parse = xml => ctx.parseBackstoriesFromXML('<Defs>' + xml + '</Defs>');
  const story = (id, body, parent) => '<BackstoryDef' + (parent ? ' ParentName="' + parent + '"' : '')
    + '><defName>' + id + '</defName><slot>Adulthood</slot>' + body + '</BackstoryDef>';
  const base = '<BackstoryDef Name="ArbitraryBase" Abstract="true"><slot>Childhood</slot>'
    + '<title>parent title</title><titleShort>parent</titleShort><description>Parent story.</description>'
    + '<skillGains><Mining>4</Mining><Plants>3</Plants></skillGains>'
    + '<workDisables><li>ManualDumb</li></workDisables></BackstoryDef>';
  const xml = base
    + '<BackstoryDef Name="Middle" ParentName="ArbitraryBase" Abstract="True" />'
    + story('Inherited', '<title>child title</title>', 'Middle')
    + story('Append', '<workDisables><li>Caring</li></workDisables>'
      + '<skillGains><Mining>0</Mining><Intellectual>2</Intellectual></skillGains>', 'ArbitraryBase')
    + story('Replace', '<workDisables Inherit="False"><li>Mining</li></workDisables>'
      + '<skillGains Inherit="False"><Intellectual>2</Intellectual></skillGains>', 'ArbitraryBase')
    + story('Clear', '<workDisables Inherit="False"/>', 'ArbitraryBase')
    + story('Empty', '<workDisables/>', 'ArbitraryBase')
    + story('Text', '<workDisables>Mining, Caring</workDisables>', 'ArbitraryBase')
    + story('Missing', '<workDisables>Caring</workDisables>', 'MissingParent')
    + story('Unrelated', '')
    + story('UnknownTag', '<workDisables>Caring, FutureTag</workDisables>');
  const parsed = parse(xml);
  ok(!parsed.ArbitraryBase && !parsed.Middle, 'abstract nodes stay out of the catalogue');
  ok(parsed.Inherited.disabledWorkTagsExact.join() === 'ManualDumb', 'multi-level restriction inheritance');
  ok(parsed.Inherited.title === 'Child title' && parsed.Inherited.slot === 'adult'
    && parsed.Inherited.titleShort === 'Parent' && parsed.Inherited.desc === 'Parent story.', 'scalar inheritance and child overrides');
  ok(parsed.Inherited.skills.mine === 4 && parsed.Inherited.skills.plant === 3, 'inherited skill gains');
  ok(parsed.Append.skills.mine === 0 && parsed.Append.skills.plant === 3 && parsed.Append.skills.intel === 2,
    'named skill keys merge and explicit zero overrides');
  ok(parsed.Append.disabledWorkTagsExact.join() === 'ManualDumb,Caring', 'list-form work tags append');
  ok(parsed.Replace.disabledWorkTagsExact.join() === 'Mining' && !('mine' in parsed.Replace.skills), 'Inherit False replaces lists and skills');
  ok(parsed.Clear.disabledWorkTagsExact.length === 0, 'explicit empty reset clears restrictions');
  ok(parsed.Empty.disabledWorkTagsExact.join() === 'ManualDumb', 'empty list without reset retains inherited list');
  ok(parsed.Text.disabledWorkTagsExact.join() === 'Mining,Caring', 'text-form work flags replace inherited flags');
  ok(parsed.Missing._completeness === 'partial'
    && parsed.Missing._completenessReasons.includes('unresolvedParent:MissingParent'), 'missing parents remain diagnostic');
  ok(parsed.Unrelated._completeness === 'complete' && parsed.Unrelated.permissionSources[0].presence === 'absent',
    'unrelated unrestricted story stays complete');
  ok(parsed.UnknownTag.permissionSources[0].targets[1].canonicalTarget === null, 'future tags remain unresolved rather than guessed');
  const listSkills = parse('<BackstoryDef Name="ListBase" Abstract="True"><skillGains><li><key>Mining</key><value>2</value></li></skillGains></BackstoryDef>'
    + story('ListChild', '<skillGains><li><key>Mining</key><value>3</value></li></skillGains>', 'ListBase'));
  ok(listSkills.ListChild.skills.mine === 5, 'list-format skill gains append');
  const cyclic = parse('<BackstoryDef Name="A" ParentName="B" Abstract="True"/>'
    + '<BackstoryDef Name="B" ParentName="A" Abstract="True"/>' + story('Cycle', '', 'A'));
  ok(cyclic.Cycle._completenessReasons.some(reason => reason.startsWith('cyclicInheritance:')), 'cyclic parents do not crash');
  const duplicate = parse(story('Duplicate', '<workDisables>Mining</workDisables>') + story('Duplicate', '<workDisables>Caring</workDisables>'));
  ok(duplicate.Duplicate._completeness === 'partial' && duplicate.Duplicate.disabledWorkTagsExact.length === 0,
    'duplicate conflicts cannot manufacture a definite block');
  ok(Object.keys(parse('')).length === 0 && Object.keys(ctx.parseBackstoriesFromXML('<broken')).length === 0, 'malformed input is safe');

  const source = (modId, file) => ({ modId, file, scanOrder: 0, sourceOrder: 0 });
  const options = { sourceMap: {
    '@ArbitraryBase': [source('core.fixture', 'C:/Game/1.6/Defs/base.xml')],
    Filtered: [source('inactive.fixture', 'C:/Mod/1.6/Defs/a.xml'),
      source('active.fixture', 'C:/Mod/1.5/Defs/b.xml'), source('active.fixture', 'C:/Mod/1.6/Defs/c.xml')],
  }, activePackageResolution: { ids: ['core.fixture', 'active.fixture'], completeness: 'complete' },
  runtimeFingerprint: { version: '1.6.4871' } };
  const filtered = ctx.parseBackstoriesFromXML('<Defs>' + base
    + story('Filtered', '<workDisables>Mining</workDisables>', 'ArbitraryBase')
    + story('Filtered', '<workDisables>Caring</workDisables>', 'ArbitraryBase')
    + story('Filtered', '', 'ArbitraryBase') + '</Defs>', options);
  ok(filtered.Filtered._completeness === 'complete' && filtered.Filtered.disabledWorkTagsExact.join() === 'ManualDumb',
    'inactive and old-version definitions cannot override the active story');
  ok(filtered.Filtered._provenance.sources.length === 2 && filtered.Filtered.modId === 'active.fixture', 'parent and child provenance survives');
  const patched = ctx.parseBackstoriesFromXML('<Defs>' + base + story('Patched', '', 'ArbitraryBase') + '</Defs>', {
    uncertainty: { byType: { BackstoryDef: { '@ArbitraryBase': ['relevantPatchNotApplied'] } } },
  });
  ok(patched.Patched._completeness === 'partial' && patched.Patched.disabledWorkTagsExact.length === 0,
    'unapplied parent patches propagate uncertainty');

  // Exercise production scanner extraction, including cross-file parent fragments.
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const extraction = main.slice(main.indexOf('  const extractDefs = (content) => {'), main.indexOf('  // Directories that never contain Def XMLs'));
  const scanner = vm.createContext({});
  vm.runInContext('const addReason = (list, reason) => { if (!list.includes(reason)) list.push(reason); };'
    + extraction + ';globalThis.extract = extractDefs;', scanner);
  const extracted = scanner.extract('<Defs>' + base + '<BackstoryDef Name="Middle" ParentName="ArbitraryBase" Abstract="True" />'
    + '<Example.AlienBackstoryDef ParentName="Middle"><defName>Derived</defName><slot>Adulthood</slot></Example.AlienBackstoryDef></Defs>');
  ok(parse(extracted.bs).Derived.disabledWorkTagsExact.join() === 'ManualDumb', 'scanner retains derived types and self-closing parents');
  const patch = scanner.extract('<Patch><Operation Class="PatchOperationReplace"><xpath>Defs/BackstoryDef[@Name="ArbitraryBase"]/workDisables</xpath>'
    + '<value>' + story('PatchPayload', '') + '</value></Operation></Patch>');
  ok(!patch.bs && patch.pu.byType.BackstoryDef.includes('@ArbitraryBase'), 'patch payloads stay out of catalogue and retain targeted uncertainty');
  ok(!scanner.extract('<!--' + story('Comment', '') + '-->').bs, 'commented-out definitions are ignored');

  const roleXML = '<Defs><PreceptDef Name="UnusualBase" Abstract="True"><preceptClass>Precept_Role</preceptClass>'
    + '<roleDisabledWorkTags><li>Constructing</li></roleDisabledWorkTags></PreceptDef>'
    + '<PreceptDef Name="UnusualMiddle" ParentName="UnusualBase" Abstract="True"/>'
    + '<PreceptDef ParentName="UnusualMiddle"><defName>FutureSpecialist</defName><label>future specialist</label></PreceptDef>'
    + '<PreceptDef><defName>NotARole</defName><label>ordinary precept</label></PreceptDef></Defs>';
  const extractedRoles = scanner.extract(roleXML);
  const roles = ctx.parseRolesFromXML('<Defs>' + extractedRoles.ro + '</Defs>');
  ok(roles.FutureSpecialist && roles.FutureSpecialist.disabledWorkTagsExact.join() === 'Constructing',
    'scanner and role parser discover role identity through arbitrarily named parent chains');
  ok(!roles.NotARole && !roles.UnusualBase, 'ordinary precepts and abstract bases never become roles');

  // Saved v8 scans contain exact Constructing but lack a corresponding legacy
  // incap entry. Reproduce the startup grid fallback before WorkTypeDefs load.
  App.getXeno = () => ({ genes: [], incapable: [] });
  App.getTrait = () => null;
  App.getRole = id => Object.values(App.state.scannedRoles).find(role => role.id === id);
  App.state.scannedRoles = {
    plants: { id: 'plants', label: 'Plants Specialist', definitionDriven: true, incap: ['animals', 'crafting', 'cooking', 'mining'],
      disabledWorkTagsExact: ['Animals', 'Crafting', 'Cooking', 'Constructing', 'Mining'] },
    animal: { id: 'animal', label: 'Animal Specialist', definitionDriven: true, incap: ['crafting', 'cooking', 'plantwork', 'mining'],
      disabledWorkTagsExact: ['Crafting', 'Cooking', 'PlantWork', 'Constructing', 'Mining'] },
    future: roles.FutureSpecialist,
  };
  const construction = ctx.JOBS.find(job => job.id === 'construction');
  const startupContext = {
    permission() { return { state: 'unknown', unknowns: [{ explanation: { code: 'permission.policy.unknown' } }] }; },
    availability() { return { state: 'unknown' }; },
  };
  for (const role of ['plants', 'animal', roles.FutureSpecialist.id]) {
    const pawn = { role, incapable: [], traits: [], health: [] };
    ok(App._c7CellState(startupContext, construction, pawn).state === 'blocked',
      role + ': Construction is disabled even before background definitions load');
    const tooltip = App._c7Tooltip(App._c7CellState(startupContext, construction, pawn), pawn, construction);
    ok(tooltip.includes('Role: ' + App.getRole(role).label) && tooltip.includes('prevents this work'),
      role + ': startup fallback explains the exact role restriction');
    const evidence = ctx.CapabilityEvidence.fromRole(pawn);
    ok(evidence.effects.some(effect => effect.type === 'disableWorkTag' && effect.target === 'Constructing'),
      role + ': exact Construction restriction survives canonical role evidence');
  }
  const expectedBlocked = {
    plants: ['handling', 'cooking', 'construction', 'mining', 'smithing', 'tailoring', 'crafting', 'fishing'],
    animal: ['cooking', 'construction', 'growing', 'mining', 'plant_cut', 'smithing', 'tailoring', 'crafting'],
  };
  for (const role of ['plants', 'animal']) {
    const pawn = { role, incapable: [], traits: [], health: [] };
    for (const jobId of ['handling', 'cooking', 'construction', 'growing', 'mining', 'plant_cut',
      'smithing', 'tailoring', 'crafting', 'fishing', 'hauling', 'cleaning', 'art_work']) {
      const job = ctx.JOBS.find(item => item.id === jobId);
      ok((App._c7CellState(startupContext, job, pawn).state === 'blocked') === expectedBlocked[role].includes(jobId),
        role + ': installed role/work-tag parity for ' + jobId);
    }
  }
  const narrowPawn = { role: roles.FutureSpecialist.id, incapable: [], traits: [], health: [] };
  ok(!App.isIncapable(narrowPawn, ctx.JOBS.find(job => job.id === 'crafting')),
    'construction-only mod role does not disable crafting via skilled labour');

  scanResult = { backstoriesXml: '<Defs>' + xml + '</Defs>' };
  await App._mergeScannedTraitsGenes('fixture', { background: true });
  ok(App._resolveBackstory('Inherited').disabledWorkTagsExact.join() === 'ManualDumb', 'scan merge reaches pawn backstory lookup');
  const evidence = ctx.CapabilityEvidence.fromBackstories({ adulthood: 'Inherited' });
  ok(evidence.effects.some(effect => effect.type === 'disableWorkTag' && effect.target === 'ManualDumb'), 'canonical evidence gets inherited restriction');
  ok(evidence.unresolved.length === 0, 'resolved inheritance adds no broad ambiguity');
  const policy = tags => ({ jobId: 'fixture', state: 'definitionBacked', completeness: 'complete',
    workTypeDefName: 'FixtureWork', provenance: {}, permission: { workTags: { values: tags, completeness: 'complete' } },
    execution: { completeness: 'complete', paths: [{ pathId: 'free', completeness: 'complete', allOf: [] }] } });
  const report = tags => ctx.PermissionResolver.resolve({ pawnId: 'pawn',
    evidence: { effects: evidence.effects, unresolvedSources: evidence.unresolved, pawnState: { raceDefName: 'FixtureRace', age: 20 } },
    capacities: {}, definitionSnapshot: { jobPolicies: { fixture: policy(tags) }, raceWorkPolicies: {
      FixtureRace: { entries: {}, catalogueCompleteness: 'complete', entryCompleteness: {} },
    } },
  }, 'fixture');
  const blocked = report(['ManualDumb', 'Hauling']);
  ok(blocked.state === 'blocked', 'canonical permission blocks inherited disabled work');
  ok(report(['Caring']).state === 'allowed', 'unrelated work remains allowed');
  const html = App._c7GridCellHTML('pawn', { id: 'fixture' }, 2, {
    permission() { return blocked; }, availability() { return { state: 'available', blockers: [], unknowns: [] }; },
  });
  ok(/prio-box incap/.test(html) && !/onmousedown/.test(html), 'priority cell displays non-editable disabled state');
  scanResult.backstoriesXml = '<Defs>' + story('Inherited', '<workDisables>None</workDisables>') + '</Defs>';
  await App._mergeScannedTraitsGenes('fixture', { background: true });
  ok(App._resolveBackstory('Inherited').disabledWorkTagsExact.length === 0, 'rescan refreshes old scanner entries and removes stale restrictions');
  const vanillaId = ctx.BACKSTORIES[0].id;
  scanResult.backstoriesXml = '<Defs>' + story(vanillaId, '<workDisables>Caring</workDisables>') + '</Defs>';
  await App._mergeScannedTraitsGenes('fixture', { background: true });
  ok(App._resolveBackstory(vanillaId).disabledWorkTagsExact.join() === 'Caring', 'scanned vanilla definition overrides baked fallback');
  ok(App._getBackstoriesForSlot('adult').filter(item => item.id === vanillaId).length === 1, 'picker does not duplicate scanned vanilla definitions');
  return { name: 'backstory inheritance and priority integration', total, failures };
};
