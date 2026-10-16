/** Definition-driven ideology role parsing and resolution contracts. */
const vm = require('vm');
const { loadScripts } = require('./_harness');
const { DOMParserShim } = require('./_xml-dom-shim');

module.exports = function run() {
  let total = 0;
  let failures = 0;
  const ok = (condition, label) => {
    total++;
    if (!condition) { failures++; console.log('  FAIL ' + label); }
  };

  const App = {
    state: { scannedRoles: {} },
    _roleDefinitionIsActive() { return true; },
  };
  const ctx = loadScripts(['data.js', 'capability-evidence.js'], {
    App,
    DOMParser: DOMParserShim,
  });
  vm.runInContext([
    'globalThis._parseRoles = parseRolesFromXML',
    'globalThis._roleEvidence = CapabilityEvidence',
  ].join(';'), ctx);

  const xml = [
    '<Defs>',
    '<PreceptDef Name="PreceptRoleBase" Abstract="True">',
    '<preceptClass>Precept_Role</preceptClass>',
    '<roleRequiredWorkTags><li>Violent</li></roleRequiredWorkTags>',
    '</PreceptDef>',
    '<PreceptDef ParentName="PreceptRoleBase">',
    '<defName>IdeoRole_PlantSpecialist</defName><label>inactive plant role</label>',
    '<roleDisabledWorkTags><li>Cooking</li></roleDisabledWorkTags>',
    '</PreceptDef>',
    '<PreceptDef ParentName="PreceptRoleBase">',
    '<defName>IdeoRole_PlantSpecialist</defName><label>old plant role</label>',
    '<roleDisabledWorkTags><li>Mining</li></roleDisabledWorkTags>',
    '</PreceptDef>',
    '<PreceptDef ParentName="PreceptRoleBase">',
    '<defName>IdeoRole_PlantSpecialist</defName><label>cultivation scientist</label>',
    '<description>Current role definition.</description>',
    '<roleDisabledWorkTags><li>Animals</li><li>Crafting</li></roleDisabledWorkTags>',
    '<roleEffects>',
    '<li Class="RoleEffect_PawnStatOffset"><statDef>WorkSpeedGlobal</statDef><modifier>0.3</modifier></li>',
    '<li Class="RoleEffect_PawnStatFactor"><statDef>PlantWorkSpeed</statDef><modifier>1.25</modifier></li>',
    '</roleEffects>',
    '<roleRequirements><li Class="RoleRequirement_Skills"><skills><Plants>6</Plants></skills></li></roleRequirements>',
    '<grantedAbilities><li>PlantCommand</li></grantedAbilities>',
    '</PreceptDef>',
    '<PreceptDef ParentName="PreceptRoleBase">',
    '<defName>VME_IdeoRole_Commissar</defName><label>commissar</label>',
    '<roleEffects><li Class="VME.RoleEffect_Custom" /></roleEffects>',
    '</PreceptDef>',
    '<PreceptDef ParentName="PreceptRoleBase"><defName>FixturePatchedRole</defName>',
    '<roleDisabledWorkTags><li>Mining</li></roleDisabledWorkTags></PreceptDef>',
    '<PreceptDef ParentName="PreceptRoleBase"><defName>FixtureConflictRole</defName>',
    '<roleDisabledWorkTags><li>Mining</li></roleDisabledWorkTags></PreceptDef>',
    '<PreceptDef ParentName="PreceptRoleBase"><defName>FixtureConflictRole</defName>',
    '<roleDisabledWorkTags><li>Cooking</li></roleDisabledWorkTags></PreceptDef>',
    '</Defs>',
  ].join('');
  const source = (modId, file, scanOrder) => ({ modId, file, scanOrder, sourceOrder: 0 });
  const roles = ctx._parseRoles(xml, {
    activePackageResolution: {
      ids: ['ludeon.rimworld', 'ludeon.rimworld.ideology', 'fixture.active'],
      completeness: 'complete', reasons: [],
    },
    runtimeFingerprint: { version: '1.6.4871 rev1234' },
    sourceMap: {
      '@PreceptRoleBase': [source('ludeon.rimworld.ideology', 'C:/RimWorld/Data/Ideology/Defs/base.xml', 0)],
      IdeoRole_PlantSpecialist: [
        source('fixture.inactive', 'C:/Mods/Inactive/1.6/Defs/roles.xml', 1),
        source('fixture.active', 'C:/Mods/Fixture/1.5/Defs/roles.xml', 2),
        source('fixture.active', 'C:/Mods/Fixture/1.6/Defs/roles.xml', 3),
      ],
      VME_IdeoRole_Commissar: [source('fixture.active', 'C:/Mods/Fixture/1.6/Defs/roles.xml', 4)],
      FixturePatchedRole: [source('fixture.active', 'C:/Mods/Fixture/1.6/Defs/patched.xml', 5)],
      FixtureConflictRole: [
        source('fixture.active', 'C:/Mods/Fixture/1.6/Defs/conflict-a.xml', 6),
        source('fixture.active', 'C:/Mods/Fixture/1.6/Defs/conflict-b.xml', 7),
      ],
    },
    uncertainty: {
      byType: { PreceptRoleDef: {
        IdeoRole_PlantSpecialist: ['relevantPatchNotApplied'],
        FixturePatchedRole: ['relevantPatchNotApplied'],
      } },
      dataset: { PreceptRoleDef: [] },
      sources: {
        byType: { PreceptRoleDef: {
          IdeoRole_PlantSpecialist: [
            { reason: 'relevantPatchNotApplied', modId: 'fixture.inactive', file: 'C:/Mods/Inactive/1.6/Patches/roles.xml' },
            { reason: 'relevantPatchNotApplied', modId: 'fixture.active', file: 'C:/Mods/Fixture/1.5/Patches/roles.xml' },
          ],
          FixturePatchedRole: [
            { reason: 'relevantPatchNotApplied', modId: 'fixture.active', file: 'C:/Mods/Fixture/1.6/Patches/roles.xml' },
          ],
        } },
        dataset: { PreceptRoleDef: [] },
      },
    },
  });

  const plant = roles.IdeoRole_PlantSpecialist;
  ok(plant && plant.id === 'plants',
    'RD-001 known singular Plant Specialist maps to the stable app role ID');
  ok(plant && plant.label === 'Cultivation scientist',
    'RD-002 active current-version definition wins over inactive and stale copies');
  ok(plant && plant.disabledWorkTagsExact.join(',') === 'Animals,Crafting',
    'RD-003 explicit active role work-tag restrictions are retained exactly');
  ok(plant && plant.requiredWorkTagsExact.join(',') === 'Violent',
    'RD-004 inherited required work tags are retained');
  ok(plant && plant.statOffsetsExact[0].statDefId === 'WorkSpeedGlobal'
    && plant.statOffsetsExact[0].value === 0.3,
  'RD-005 exact role stat offsets are parsed');
  ok(plant && plant.statFactorsExact[0].statDefId === 'PlantWorkSpeed'
    && plant.statFactorsExact[0].value === 1.25,
  'RD-006 exact role stat factors are parsed');
  ok(plant && plant.requirements[0].skills[0].skillDefId === 'Plants'
    && plant.requirements[0].skills[0].minimum === 6,
  'RD-007 role skill requirements retain exact definition identity');
  ok(plant && plant.grantedAbilities.join(',') === 'PlantCommand',
    'RD-008 role abilities retain exact definition identity');
  ok(plant && plant.definitionCompleteness === 'complete',
    'RD-008A inactive and stale-version patches do not poison the active role definition');

  const commissar = roles.VME_IdeoRole_Commissar;
  ok(commissar && commissar.id === 'mod_role_vme_ideorole_commissar',
    'RD-009 unknown mod role receives a deterministic exact-definition ID');
  ok(commissar && commissar.disabledWorkTagsExact.length === 0,
    'RD-010 verified absence of disabled tags remains an exact empty restriction set');
  ok(commissar && commissar.requiredWorkTagsExact.join(',') === 'Violent',
    'RD-011 mod role inherits required work tags without inventing disabled work');
  ok(commissar && commissar.unsupportedRoleEffects.join(',') === 'VME.RoleEffect_Custom',
    'RD-012 unsupported non-permission effects remain diagnostic');
  ok(commissar && commissar.modSource === 'fixture.active',
    'RD-013 active mod provenance is retained for the UI and evidence');

  const patched = roles.FixturePatchedRole;
  ok(patched && patched.definitionCompleteness === 'partial'
    && patched.definitionCompletenessReasons.includes('relevantPatchNotApplied'),
  'RD-014 unapplied relevant patches mark the role definition partial');
  ok(patched && patched.disabledWorkTagsExact === undefined && patched.incap.length === 0,
    'RD-015 partial role definitions are permissive instead of guessing restrictions');

  const conflict = roles.FixtureConflictRole;
  ok(conflict && conflict.definitionCompletenessReasons.includes('conflictingActiveDefinitions'),
    'RD-016 conflicting active definitions are explicit uncertainty');
  ok(conflict && conflict.disabledWorkTagsExact === undefined && conflict.incap.length === 0,
    'RD-017 conflicting active definitions cannot falsely disable work');

  let malformedSafe = true;
  try { ctx._parseRoles('<Defs><PreceptDef><defName>Broken'); } catch (_) { malformedSafe = false; }
  ok(malformedSafe, 'RD-018 malformed role XML degrades safely');

  App.state.scannedRoles = roles;
  const evidence = ctx._roleEvidence.fromRole({ role: plant.id });
  ok(evidence.effects.some(item => item.type === 'disableWorkTag' && item.target === 'Animals')
    && evidence.effects.some(item => item.type === 'disableWorkTag' && item.target === 'Crafting'),
  'RD-019 capability evidence consumes exact scanned role restrictions');
  ok(evidence.effects.some(item => item.type === 'statOffset'
    && item.target === 'WorkSpeedGlobal' && item.value === 0.3),
  'RD-020 capability evidence consumes exact scanned stat offsets');
  ok(evidence.effects.some(item => item.type === 'statFactor'
    && item.target === 'PlantWorkSpeed' && item.value === 1.25),
  'RD-021 capability evidence consumes exact scanned stat factors');
  ok(evidence.effects.filter(item => item.type === 'statOffset'
    && (item.target === 'WorkSpeedGlobal' || item.target === 'workSpeedGlobal')).length === 1,
  'RD-022 definition-driven global work speed is not emitted twice');
  const commissarEvidence = ctx._roleEvidence.fromRole({ role: commissar.id });
  ok(!commissarEvidence.effects.some(item => item.type === 'disableWorkTag'),
    'RD-023 verified unrestricted mod role emits no false incapability');

  const appCtx = loadScripts(['data.js', 'app.js'], {
    DOMParser: DOMParserShim,
    document: {
      body: { classList: { add() {}, remove() {}, toggle() {} } },
      documentElement: { style: { setProperty() {} }, setAttribute() {} },
      addEventListener() {}, getElementById() { return null; },
      querySelector() { return null; }, querySelectorAll() { return []; },
    },
    window: { addEventListener() {} },
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    requestAnimationFrame(callback) { callback(); return 1; },
    cancelAnimationFrame() {},
  });
  appCtx.App.state.scannedRoles = roles;
  appCtx.App.state.importMeta = { modIds: ['fixture.active', 'ludeon.rimworld.ideology'] };
  appCtx.App.state.saveModIdSet = new Set(['fixture.active', 'ludeon.rimworld.ideology']);
  appCtx.App.state.pawns = [
    { id: 'save-role', role: 'none', roleSource: 'save', saveRoleDef: 'VME_IdeoRole_Commissar' },
    { id: 'manual-role', role: 'leader', roleSource: 'user', saveRoleDef: 'VME_IdeoRole_Commissar' },
  ];
  ok(appCtx.App.getRoleByDefName('VME_IdeoRole_Commissar').id === commissar.id,
    'RD-024 app role catalogue resolves a scanned exact defName');
  const reconciled = appCtx.App._reconcileSaveRoleDefinitions();
  ok(reconciled === 1 && appCtx.App.state.pawns[0].role === commissar.id,
    'RD-025 a save-sourced pawn adopts the scanned exact role after background scan');
  ok(appCtx.App.state.pawns[1].role === 'leader',
    'RD-026 user-selected roles remain untouched by save-role reconciliation');

  return { name: 'definition-driven ideology roles', failures, total };
};
