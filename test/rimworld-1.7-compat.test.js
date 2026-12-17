/**
 * RimWorld 1.7 compatibility regressions.
 *
 * 1.7 (Waylith Engine) loads a mod's nearest lower version folder (or LoadFolders.xml
 * entry) when the mod has no 1.7 folder. This was verified against a real 1.7.4976
 * save, where defs that exist only in unupdated mods' 1.6 folders were present.
 * The scanner therefore resolves, per mod root, which version folders load for the
 * running game, and the role and backstory parsers honour that resolution instead
 * of requiring the folder name to equal the runtime branch.
 *
 * Runs from a clean clone after `npm ci` (which installs @xmldom/xmldom via
 * electron-builder): `node test/rimworld-1.7-compat.test.js`. It also runs as
 * part of the local `node test/run-tests.js` suite. No save or game files needed.
 */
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
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // -- A. Scanner load-folder resolution (pure function extracted from main.js) --
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8').replace(/\r\n/g, '\n');
  const start = main.indexOf('function resolveModLoadBranches(');
  const end = main.indexOf('\n}\n', start) + 2;
  ok(start > 0 && end > start, 'V17-A00 resolveModLoadBranches exists in main.js');
  const scanner = vm.createContext({});
  if (start > 0) vm.runInContext(main.slice(start, end) + ';globalThis.resolve = resolveModLoadBranches;', scanner);
  const resolveRaw = scanner.resolve || (() => null);
  const resolve = (...args) => { const r = resolveRaw(...args); return r && { branches: r.branches, source: r.source }; };
  ok(same(resolve(['1.5', '1.6', '1.7'], null, '1.7'), { branches: ['1.7'], source: 'default' }),
    'V17-A01 exact version folder wins when present');
  ok(same(resolve(['1.4', '1.5', '1.6'], null, '1.7'), { branches: ['1.6'], source: 'default' }),
    'V17-A02 unupdated mod falls back to its nearest lower folder on 1.7');
  ok(same(resolve(['1.5', '1.6', '1.7'], null, '1.6'), { branches: ['1.6'], source: 'default' }),
    'V17-A03 1.6 runtime ignores a newer 1.7 folder');
  ok(same(resolve(['1.9', '1.8'], null, '1.7'), { branches: ['1.8'], source: 'default' })
    && same(resolve(['1.5', '1.8'], null, '1.7'), { branches: ['1.5'], source: 'default' }),
  'V17-A04 with no folder at or below the runtime the lowest newer folder loads (InitLoadFolders)');
  ok(same(resolve(['1.9', '1.10'], null, '1.10'), { branches: ['1.10'], source: 'default' })
    && same(resolve(['1.9', '1.10'], null, '1.11'), { branches: ['1.10'], source: 'default' }),
  'V17-A05 versions compare numerically, not as decimals or strings');
  const lf = '<loadFolders><!-- <v1.7><li>Broken</li></v1.7> -->'
    + '<v1.5><li>/</li><li>1.5</li></v1.5>'
    + '<v1.6><li>/</li><li>Common</li><li>1.6</li><li IfModActive="other.mod">1.6/Compat</li></v1.6>'
    + '</loadFolders>';
  ok(same(resolve(['1.5', '1.6'], lf, '1.7'), { branches: ['1.6'], source: 'loadFolders' }),
    'V17-A06 LoadFolders without v1.7 uses the nearest lower block; comments ignored');
  ok(same(resolve(['1.5', '1.6'], lf, '1.5'), { branches: ['1.5'], source: 'loadFolders' }),
    'V17-A07 LoadFolders exact block is used when present');
  ok(same(resolve(['1.6'], '<loadFolders><v1.7><li>/</li><li>Common</li></v1.7></loadFolders>', '1.7'),
    { branches: [], source: 'loadFolders' }),
  'V17-A08 LoadFolders 1.7 block that lists no version folder loads none');
  ok(same(resolve(['1.6'], '<loadFolders></loadFolders>', '1.7'), { branches: ['1.6'], source: 'default' }),
    'V17-A09 empty LoadFolders falls back to default folder rules');
  ok(resolve(['1.6'], null, '') === null && resolve(['1.6'], null, 'garbage') === null,
    'V17-A10 unknown runtime yields no resolution');
  ok(same(resolve(['1.6'], '<loadFolders><v1.6><li>1.6</li>', '1.7'), { branches: ['1.6'], source: 'default' }),
    'V17-A11 malformed LoadFolders falls back to default folder rules');
  ok(same(resolve(['1.6'], '<loadFolders><v1.6><li>/</li><li IfModActive="some.mod">1.6/Mods/Some</li></v1.6></loadFolders>', '1.7'),
    { branches: ['1.6'], source: 'loadFolders' }),
  'V17-A12 conditional LoadFolders entries keep their version branch (conditions are evaluated per file, see G)');
  ok(same(resolve(['1.5'], '<loadFolders><v1.8><li>1.8</li></v1.8><default><li>/</li><li>1.5</li></default></loadFolders>', '1.7'),
    { branches: ['1.5'], source: 'loadFolders' }),
  'V17-A13 LoadFolders <default> block is used when no version key applies');
  ok(same(resolve(['1.5', '1.6'], '<loadFolders><v1.5><li>1.5</li></v1.5><v1.6></v1.6></loadFolders>', '1.7'),
    { branches: [], source: 'loadFolders' }),
  'V17-A14 an empty chosen LoadFolders block loads no version folder');
  ok(same(resolve(['1.9', '1.10'], '<loadFolders><v1.9><li>1.9</li></v1.9><v1.10><li>1.10</li></v1.10></loadFolders>', '1.10'),
    { branches: ['1.9'], source: 'loadFolders' }),
  'V17-A15 LoadFolders keys follow RimWorld string ordering (differs from directories only at 1.10+)');
  ok(same(resolve(['1.6'], '<loadFolders><V1.6><li>1.6</li></V1.6></loadFolders>', '1.7'),
    { branches: ['1.6'], source: 'loadFolders' }),
  'V17-A16 LoadFolders keys are case-insensitive with the v prefix stripped');

  // -- B. Renderer helper --
  const ctx = loadScripts(['data.js'], { App: {}, DOMParser: DOMParserShim, document: undefined, window: undefined });
  // Public parsers are exercised directly below so these checks fail behaviourally,
  // not just on a missing helper, against code that predates the fix.
  vm.runInContext('globalThis._match = typeof _versionFolderMatchesRuntime === "function" ? _versionFolderMatchesRuntime : null;'
    + 'globalThis._roles = parseRolesFromXML; globalThis._bs = parseBackstoriesFromXML;', ctx);
  ok(typeof ctx._match === 'function', 'V17-B00 renderer version-folder helper exists');
  const match = ctx._match || (() => false);
  const resolution = { runtimeBranch: '1.7', roots: {
    'c:/workshop/294100/111': { branches: ['1.6'], source: 'default' },
    'c:/workshop/294100/222': { branches: ['1.7'], source: 'default' },
  } };
  ok(match('C:/Workshop/294100/111/Defs/a.xml', '1.7', resolution), 'V17-B01 files outside version folders always load');
  ok(match('C:\\Workshop\\294100\\111\\1.6\\Defs\\a.xml', '1.7', resolution),
    'V17-B02 resolved 1.6 folder loads on 1.7 (Windows separators, case-insensitive root)');
  ok(!match('C:/Workshop/294100/111/1.5/Defs/a.xml', '1.7', resolution), 'V17-B03 superseded older folder is excluded');
  ok(!match('C:/Workshop/294100/222/1.6/Defs/a.xml', '1.7', resolution)
    && match('C:/Workshop/294100/222/1.7/Defs/a.xml', '1.7', resolution),
  'V17-B04 updated mod loads only its 1.7 folder');
  ok(!match('C:/Mods/Other/1.6/Defs/a.xml', '1.7', resolution) && match('C:/Mods/Other/1.7/Defs/a.xml', '1.7', resolution),
    'V17-B05 unresolved roots keep the previous exact-branch rule');
  ok(!match('C:/Workshop/294100/111/1.6/Defs/a.xml', '1.7', { runtimeBranch: '1.6', roots: resolution.roots }),
    'V17-B06 a resolution for a different runtime branch is ignored');
  ok(match('C:/Mods/X/1.5/Defs/a.xml', null, resolution) && match(null, '1.7', resolution),
    'V17-B07 missing runtime or file keeps the definition');

  // -- C. Backstories: modded work restrictions survive on 1.7 --
  const story = (id, tag) => '<BackstoryDef><defName>' + id + '</defName><slot>Adulthood</slot>'
    + '<title>' + tag + '</title><workDisables><li>' + tag + '</li></workDisables></BackstoryDef>';
  const src = (file) => ({ modId: 'fixture.mod', file, scanOrder: 0, sourceOrder: 0 });
  const bsXml = '<Defs>' + story('OnlySixteen', 'Mining') + story('Updated', 'Cooking') + story('Updated', 'Caring') + '</Defs>';
  const bsMap = {
    OnlySixteen: [src('C:/Workshop/294100/111/1.6/Defs/b.xml')],
    Updated: [src('C:/Workshop/294100/222/1.6/Defs/b.xml'), src('C:/Workshop/294100/222/1.7/Defs/b.xml')],
  };
  const active = { ids: ['fixture.mod'], completeness: 'complete' };
  const bs17 = ctx._bs(bsXml, { sourceMap: bsMap, activePackageResolution: active,
    runtimeFingerprint: { version: '1.7.4976' }, versionFolderResolution: resolution });
  ok(bs17.OnlySixteen && bs17.OnlySixteen.disabledWorkTagsExact.join() === 'Mining',
    'V17-C01 1.6-only modded backstory keeps its work restriction on 1.7');
  ok(bs17.Updated && bs17.Updated.disabledWorkTagsExact.join() === 'Caring',
    'V17-C02 updated mod uses its 1.7 definition, not the stale 1.6 copy');
  const bsLegacy = ctx._bs(bsXml, { sourceMap: bsMap, activePackageResolution: active,
    runtimeFingerprint: { version: '1.7.4976' } });
  ok(!bsLegacy.OnlySixteen, 'V17-C03 without a scanner resolution the previous exact-branch rule is unchanged');
  const bs16 = ctx._bs(bsXml, { sourceMap: bsMap, activePackageResolution: active,
    runtimeFingerprint: { version: '1.6.4871' }, versionFolderResolution: { runtimeBranch: '1.6', roots: {
      'c:/workshop/294100/111': { branches: ['1.6'] }, 'c:/workshop/294100/222': { branches: ['1.6'] } } } });
  ok(bs16.OnlySixteen && bs16.Updated && bs16.Updated.disabledWorkTagsExact.join() === 'Cooking',
    'V17-C04 1.6 runtime still selects 1.6 definitions');

  // -- D. Ideology roles: modded roles survive on 1.7 --
  const role = (id, tag) => '<PreceptDef><defName>' + id + '</defName><label>' + id + '</label>'
    + '<preceptClass>Precept_Role</preceptClass><roleDisabledWorkTags><li>' + tag + '</li></roleDisabledWorkTags></PreceptDef>';
  const roleXml = '<Defs>' + role('Fixture_RoleSixteen', 'Mining') + role('Fixture_RoleUpdated', 'Cooking')
    + role('Fixture_RoleUpdated', 'Caring') + '</Defs>';
  const roleMap = {
    Fixture_RoleSixteen: [src('C:/Workshop/294100/111/1.6/Defs/r.xml')],
    Fixture_RoleUpdated: [src('C:/Workshop/294100/222/1.6/Defs/r.xml'), src('C:/Workshop/294100/222/1.7/Defs/r.xml')],
  };
  const roles17 = ctx._roles(roleXml, { sourceMap: roleMap, activePackageResolution: active,
    runtimeFingerprint: { version: '1.7.4976 rev1043' }, versionFolderResolution: resolution });
  const sixteen = roles17.Fixture_RoleSixteen;
  const updated = roles17.Fixture_RoleUpdated;
  ok(sixteen && sixteen.disabledWorkTagsExact.join() === 'Mining', 'V17-D01 1.6-only modded role is kept on 1.7');
  ok(updated && updated.disabledWorkTagsExact.join() === 'Caring' && updated.definitionCompleteness === 'complete',
    'V17-D02 updated role uses only its 1.7 definition without a false conflict');
  const rolesLegacy = ctx._roles(roleXml, { sourceMap: roleMap, activePackageResolution: active,
    runtimeFingerprint: { version: '1.7.4976 rev1043' } });
  ok(!rolesLegacy.Fixture_RoleSixteen, 'V17-D03 without a scanner resolution the previous exact-branch rule is unchanged');

  // -- G. LoadFolders conditions (IfModActive / IfModActiveAll / IfModNotActive) --
  const lfXml = '<loadFolders><v1.6><li>/</li><li>1.6</li>'
    + '<li IfModActive="Other.Books, Other.Alt">1.6/Mods/Books</li>'
    + '<li IfModActiveAll="A.One,A.Two">1.6/Mods/Both</li>'
    + '<li IfModNotActive="Bad.Mod">Compat/Safe</li></v1.6></loadFolders>';
  const lfRes = resolveRaw(['1.6'], lfXml, '1.7');
  ok(lfRes && lfRes.folders && lfRes.folders.length === 5
    && same(lfRes.folders[2], { folder: '1.6/Mods/Books', anyOf: ['Other.Books', 'Other.Alt'] })
    && same(lfRes.folders[0], { folder: '' }),
  'V17-G01 resolver returns the chosen LoadFolders entries with their conditions');
  vm.runInContext('globalThis._gate = typeof _loadFolderActivation === "function" ? _loadFolderActivation : null;', ctx);
  const gate = ctx._gate || (() => 'missing');
  const gRes = { runtimeBranch: '1.7', roots: { 'c:/w/333': lfRes } };
  const known = ids => ({ ids, completeness: 'complete' });
  const F = rel => 'C:\\W\\333\\' + rel.replace(/\//g, '\\');
  ok(gate(F('1.6/Mods/Books/Defs/r.xml'), '1.7', gRes, known(['ludeon.rimworld'])) === 'notLoaded'
    && gate(F('1.6/Mods/Books/Defs/r.xml'), '1.7', gRes, known(['other.alt'])) === 'loaded',
  'V17-G02 IfModActive loads when any listed mod is active');
  ok(gate(F('1.6/Mods/Books/Defs/r.xml'), '1.7', gRes, known(['other.books_steam'])) === 'loaded',
    'V17-G03 package ids ignore case and the _steam suffix');
  ok(gate(F('1.6/Mods/Both/Defs/r.xml'), '1.7', gRes, known(['a.one'])) === 'notLoaded'
    && gate(F('1.6/Mods/Both/Defs/r.xml'), '1.7', gRes, known(['a.one', 'a.two'])) === 'loaded',
  'V17-G04 IfModActiveAll needs every listed mod');
  ok(gate(F('Compat/Safe/Defs/r.xml'), '1.7', gRes, known(['bad.mod'])) === 'notLoaded'
    && gate(F('Compat/Safe/Defs/r.xml'), '1.7', gRes, known([])) === 'loaded',
  'V17-G05 IfModNotActive excludes when a listed mod is active');
  ok(gate(F('1.6/Defs/r.xml'), '1.7', gRes, known([])) === null && gate(F('Defs/r.xml'), '1.7', gRes, known([])) === null,
    'V17-G06 unconditional LoadFolders entries are not gated');
  ok(gate(F('OtherMods/Unlisted/Defs/r.xml'), '1.7', gRes, known([])) === 'notLoaded'
    && gate(F('OtherMods/Unlisted/Defs/r.xml'), '1.7', gRes, { ids: [], completeness: 'unknown' }) === 'notLoaded',
  'V17-G06B a folder not listed in LoadFolders never loads, with or without a mod list');
  ok(gate(F('1.6/Mods/Books/Defs/r.xml'), '1.7', gRes, { ids: ['ludeon.rimworld'], completeness: 'unknown' }) === 'unknown',
    'V17-G07 without the imported save mod list the condition is unknown, never assumed');
  ok(gate(F('1.6/Mods/Books/Defs/r.xml'), '1.6', gRes, known([])) === null
    && gate('C:/W/444/1.6/Mods/Books/Defs/r.xml', '1.7', gRes, known([])) === null,
  'V17-G08 other runtimes and roots without LoadFolders are not gated');
  const gSrc = rel => ({ modId: 'fixture.mod', file: F(rel), scanOrder: 0, sourceOrder: 0 });
  const gBs = '<Defs>' + story('GatedStory', 'Mining') + story('PlainStory', 'Cooking') + '</Defs>';
  const gMap = { GatedStory: [gSrc('1.6/Mods/Books/Defs/b.xml')], PlainStory: [gSrc('1.6/Defs/b.xml')] };
  const gBsKnown = ctx._bs(gBs, { sourceMap: gMap, activePackageResolution: known(['fixture.mod']),
    runtimeFingerprint: { version: '1.7.4976' }, versionFolderResolution: gRes });
  ok(!gBsKnown.GatedStory && gBsKnown.PlainStory && gBsKnown.PlainStory._completeness === 'complete',
    'V17-G09 backstory in an inactive-condition folder is excluded; ungated backstory unchanged');
  const gBsActive = ctx._bs(gBs, { sourceMap: gMap, activePackageResolution: known(['fixture.mod', 'other.books']),
    runtimeFingerprint: { version: '1.7.4976' }, versionFolderResolution: gRes });
  ok(gBsActive.GatedStory && gBsActive.GatedStory._completeness === 'complete'
    && gBsActive.GatedStory.disabledWorkTagsExact.join() === 'Mining',
  'V17-G10 backstory in an active-condition folder is kept with its exact restriction');
  const gBsUnknown = ctx._bs(gBs, { sourceMap: gMap, runtimeFingerprint: { version: '1.7.4976' }, versionFolderResolution: gRes });
  ok(gBsUnknown.GatedStory && gBsUnknown.GatedStory._completeness === 'partial'
    && gBsUnknown.GatedStory._completenessReasons.indexOf('loadFolderActivationUnknown') >= 0
    && gBsUnknown.GatedStory.disabledWorkTagsExact.length === 0
    && gBsUnknown.PlainStory._completeness === 'complete',
  'V17-G11 with no mod list, a gated backstory is kept but not presented as exact');
  const gRoles = '<Defs>' + role('Fixture_GatedRole', 'Mining') + '</Defs>';
  const gRoleMap = { Fixture_GatedRole: [gSrc('1.6/Mods/Books/Defs/r.xml')] };
  const gRolesKnown = ctx._roles(gRoles, { sourceMap: gRoleMap, activePackageResolution: known(['fixture.mod']),
    runtimeFingerprint: { version: '1.7.4976' }, versionFolderResolution: gRes });
  const gRolesUnknown = ctx._roles(gRoles, { sourceMap: gRoleMap,
    runtimeFingerprint: { version: '1.7.4976' }, versionFolderResolution: gRes });
  ok(!gRolesKnown.Fixture_GatedRole && gRolesUnknown.Fixture_GatedRole
    && gRolesUnknown.Fixture_GatedRole.definitionCompleteness === 'partial',
  'V17-G12 role in an inactive-condition folder is excluded; unknown mod list keeps it as partial');

  // -- E. Wiring: scanner returns the resolution and the renderer forwards it --
  ok(/providerFingerprint, runtimeFingerprint, versionFolderResolution,/.test(main),
    'V17-E01 scanner result includes versionFolderResolution');
  const editors = fs.readFileSync(path.join(__dirname, '..', 'files', 'app-editors.js'), 'utf8');
  ok((editors.match(/versionFolderResolution: result\.versionFolderResolution \|\| null/g) || []).length === 2,
    'V17-E02 role and backstory parsing receive the resolution');
  ok(main.indexOf("pathMod.join(dirPath, 'Assembly-CSharp.dll')") > 0
    && main.indexOf("pathMod.join(dirPath, 'RimWorldWin64_Data', 'Managed', 'Assembly-CSharp.dll')") > 0,
  'V17-E03 runtime fingerprint hashes the 1.7 root assembly and keeps the 1.6 layout');

  // -- F. C5 runtime contracts: exact verified builds only, everything else falls back --
  const c5 = loadScripts(['c5-runtime-contract.js', 'effectiveness-registry.js', 'c5-definition-snapshot-factory.js'], {});
  vm.runInContext('globalThis._factory = C5DefinitionSnapshotFactory;'
    + 'globalThis._verified = typeof C5VerifiedRuntimes === "undefined" ? null : C5VerifiedRuntimes;'
    + 'globalThis._contract = C5RuntimeContract;', c5);
  const factory = c5._factory;
  const v16 = Object.assign({}, c5._contract.runtime);
  const v17 = { version: '1.7.4976', revision: 'rev1043', displayVersion: '1.7.4976 rev1043',
    assemblySha256: 'A75352BE43FF6FE20A45F014DD0969E90842EE6468C60655D02B9F5138EB69E7' };
  const provider = runtime => ({
    schemaVersion: 1, pawnIndependent: true, runtimeFingerprint: runtime, providerFingerprint: 'v17-fixture',
    activePackageResolution: { ids: ['ludeon.rimworld'], completeness: 'complete', reasons: [] },
    catalogueCompleteness: { skillDefs: 'complete', statDefs: 'complete', sourceOperations: 'complete',
      facets: 'complete', passions: 'unknown' },
    skillDefs: { AlwaysAvailableSkill: { defName: 'AlwaysAvailableSkill', appSkillId: 'mining',
      disablingWorkTags: [], neverDisabledBasedOnWorkTypes: true, _completeness: 'complete',
      _completenessReasons: [], _provenance: { modId: 'ludeon.rimworld', sources: [{ file: 'SkillDefs.xml' }] } } },
    sourceOperations: { traits: {}, genes: {}, geneTemplates: {}, hediffs: {}, precepts: {}, roles: {}, lifeStages: {} },
    statDefs: {}, facets: { workGivers: {}, recipes: {}, jobDefs: {} }, passions: {}, relevantPatchNotApplied: [],
  });
  ok(c5._verified && c5._verified.builds.length === 2 && Object.isFrozen(c5._verified.builds),
    'V17-F01 exactly two verified builds are registered and the list is immutable');

  const c17 = factory.runtimeCompatibility(provider(v17));
  ok(c17.state === 'compatible' && c17.basis === 'verifiedEquivalent' && c17.expected.displayVersion === '1.7.4976 rev1043',
    'V17-F02 the audited 1.7.4976 rev1043 build with its exact assembly hash is compatible');
  const s17 = factory.createSnapshot(provider(v17));
  ok(s17 && s17.definitionOnly === true && s17.runtimeVersion === '1.7.4976 rev1043' && Object.isFrozen(s17),
    'V17-F03 the 1.7 contract produces an immutable snapshot labelled with the 1.7 build');
  const s16 = factory.createSnapshot(provider(v16));
  ok(s16 && s16.runtimeVersion === '1.6.4871 rev590' && factory.runtimeCompatibility(provider(v16)).basis === 'audited',
    'V17-F04 the audited 1.6.4871 rev590 build is still supported');
  const strip = s => { const o = JSON.parse(JSON.stringify(s)); return JSON.stringify(o, (k, v) =>
    (k === 'runtimeVersion' || k === 'assemblySha256' || k === 'runtimeFingerprint' || k === 'displayVersion'
      || k === 'version' || k === 'revision') ? undefined : v); };
  ok(s16 && s17 && strip(s16) === strip(s17),
    'V17-F05 1.7 and 1.6 snapshots carry identical semantics apart from runtime identity');
  ok(factory.runtimeCompatibility(provider(Object.assign({}, v17, { assemblySha256: v17.assemblySha256.toLowerCase() }))).state === 'compatible',
    'V17-F06 assembly hash comparison is case-insensitive');

  const fallback = (label, runtime, reason) => {
    const c = factory.runtimeCompatibility(provider(runtime));
    ok(c.state === (reason === 'missingRuntimeFingerprint' ? 'unknown' : 'incompatible') && c.reason === reason
      && factory.createSnapshot(provider(runtime)) === null, label);
  };
  fallback('V17-F07 a 1.7.4976 rev1043 build with a different assembly hash falls back',
    Object.assign({}, v17, { assemblySha256: '0'.repeat(64) }), 'runtimeAssemblyMismatch');
  fallback('V17-F08 the 1.7 build without an assembly hash (older scanner) falls back',
    Object.assign({}, v17, { assemblySha256: null }), 'runtimeAssemblyMismatch');
  fallback('V17-F09 a later 1.7 beta build is not assumed identical and falls back',
    { version: '1.7.4990', revision: 'rev1100', displayVersion: '1.7.4990 rev1100', assemblySha256: v17.assemblySha256 },
    'runtimeVersionMismatch');
  fallback('V17-F10 an unaudited 1.6 revision still falls back',
    Object.assign({}, v16, { revision: 'rev591', displayVersion: '1.6.4871 rev591' }), 'runtimeVersionMismatch');
  fallback('V17-F11 a 1.7 hash paired with the 1.6 identity falls back',
    Object.assign({}, v16, { assemblySha256: v17.assemblySha256 }), 'runtimeAssemblyMismatch');
  fallback('V17-F12 a missing runtime fingerprint is unknown and yields no snapshot', null, 'missingRuntimeFingerprint');
  ok(c5._contract.runtime.displayVersion === '1.6.4871 rev590' && Object.isFrozen(c5._contract),
    'V17-F13 the packaged 1.6 contract object is unchanged');

  // -- H. The contract follows the actually installed files, never stored or claimed identity --
  const saveCtx = loadScripts(['data.js', 'app-save.js'], { App: {}, document: undefined, window: undefined });
  saveCtx.App.state = { effectivenessProvider: provider(v17), settings: {}, pawns: [] };
  const payload = JSON.stringify(saveCtx.App._buildSavePayload());
  ok(!/effectivenessProvider|runtimeFingerprint|assemblySha256/.test(payload),
    'V17-H01 persisted app state never stores the scanned runtime identity, so every session re-reads the install');

  const os = require('os');
  const crypto = require('crypto');
  const Module = require('module');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rj-v17-'));
  const install = path.join(tmp, 'RimWorld');
  fs.mkdirSync(install, { recursive: true });
  fs.writeFileSync(path.join(install, 'Version.txt'), '1.7.4976 rev1043');
  const dummy = Buffer.from('not the audited Assembly-CSharp.dll');
  fs.writeFileSync(path.join(install, 'Assembly-CSharp.dll'), dummy);
  const handlers = {};
  const deep = () => new Proxy(function () {}, { get: (t, k) => (k === 'then' ? undefined : deep()), apply: () => deep() });
  const electron = new Proxy({}, { get: (t, k) => {
    if (k === 'app') return new Proxy({}, { get: (t2, k2) => (k2 === 'whenReady' ? () => new Promise(() => {})
      : k2 === 'getPath' ? () => tmp : k2 === 'requestSingleInstanceLock' ? () => true : deep()) });
    if (k === 'ipcMain') return { handle: (n, f) => { handlers[n] = f; }, on() {}, once() {} };
    return deep();
  } });
  const mainPath = require.resolve(path.join(__dirname, '..', 'main.js'));
  const originalLoad = Module._load;
  Module._load = function (request, parent) {
    if (parent && parent.filename === mainPath) {
      if (request === 'electron') return electron;
      if (request === 'child_process') return { execSync: () => '' };
      if (request === './keyboard-hook') return deep();
    }
    return originalLoad.apply(this, arguments);
  };
  let scan = null;
  try {
    delete require.cache[mainPath];
    require(mainPath);
    scan = await handlers['scan-trait-gene-defs']({ sender: { send() {}, isDestroyed: () => false } }, install, {});
  } catch (error) {
    scan = { error: error.message };
  } finally {
    Module._load = originalLoad;
    delete require.cache[mainPath];
  }
  const fp = scan && scan.runtimeFingerprint;
  const dummyHash = crypto.createHash('sha256').update(dummy).digest('hex').toUpperCase();
  ok(fp && fp.displayVersion === '1.7.4976 rev1043' && fp.assemblySha256 === dummyHash,
    'V17-H02 the scanner fingerprints the installed Version.txt and the actual Assembly-CSharp.dll bytes '
      + (scan && scan.error ? scan.error : ''));
  const claimed = factory.runtimeCompatibility(provider(fp || {}));
  ok(claimed.state === 'incompatible' && claimed.reason === 'runtimeAssemblyMismatch'
    && factory.createSnapshot(provider(fp || {})) === null,
  'V17-H03 a 1.7.4976 rev1043 Version.txt with a different assembly cannot activate the 1.7 contract');
  fs.rmSync(tmp, { recursive: true, force: true });

  return { name: 'RimWorld 1.7 compatibility', total, failures };
};

if (require.main === module) {
  module.exports().then(r => {
    console.log((r.failures ? 'FAIL' : 'PASS') + '  ' + r.name + ': ' + r.total + ' checks, '
      + (r.failures ? r.failures + ' FAILED' : 'all passed'));
    process.exit(r.failures ? 1 : 0);
  }, e => { console.error(e); process.exit(1); });
}
