/**
 * Armoury interaction and rendering regressions.
 * Covers threat controls, editor isolation, one utility slot, body coverage,
 * utility effects, responsive pane sizing, malformed utility values, and
 * untrusted gear identifiers.
 */
const { loadScripts } = require('./_harness');

module.exports = function run() {
  let failures = 0, total = 0;
  const check = (label, ok) => { total++; if (!ok) { failures++; console.log('  FAIL', label); } };
  const elements = {};
  const element = id => (elements[id] ||= {
    id, innerHTML: '', textContent: '', value: '', checked: false,
    style: {}, classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
  });
  const document = {
    getElementById: id => elements[id] || null,
    querySelectorAll: () => [],
    body: { classList: { contains: () => false } },
  };
  const window = { innerWidth: 900 };
  const state = {
    materials: [], pawns: [], weapons: [], apparel: [], savedLoadouts: [],
    loadout: { weapon: null }, loadoutB: { weapon: null }, loadoutCoverageRegion: 'torso',
    comparisonData: {
      a: { id: 'a', name: 'Rifle A', type: 'ranged', quality: 'normal', damage: 12, warmup: 1, cooldown: 1,
        burstCount: 1, burstTicks: 0, accuracyTouch: 1, accuracyShort: 1, accuracyMedium: 1, accuracyLong: 1, range: 30, ap: 0.1 },
      b: { id: 'b', name: 'Rifle B', type: 'ranged', quality: 'normal', damage: 10, warmup: 1, cooldown: 1,
        burstCount: 1, burstTicks: 0, accuracyTouch: 1, accuracyShort: 1, accuracyMedium: 1, accuracyLong: 1, range: 30, ap: 0.1 },
      targetSharp: 0, targetBlunt: 0,
    },
    comparisonApparelData: { a: {}, b: {}, weaponAP: 0.16 },
  };
  const ctx = loadScripts(['data.js', 'engine.js', 'app-combat.js'], {
    App: {
      state,
      triggerAutoSave() {}, save() {}, toast() {},
      _checkCap() { return true; }, renderApparel() {}, renderArmoury() {},
      _defLabelOrHumanize(value) { return String(value || ''); },
      effectiveSkill() { return 10; },
    },
    document, window, prompt: () => null, _modBadge: () => '',
  });
  const App = ctx.App;

  ['comp-form-a', 'comp-form-b', 'weaponThreatControls', 'comparisonAnalysis'].forEach(element);
  App.renderComparisonView();
  check('threat controls render all supplied presets',
    elements.weaponThreatControls.innerHTML.includes('Centipede (Mechanoid)')
      && elements.weaponThreatControls.innerHTML.includes('Boss (Cataphract)'));
  const unarmoured = App._calcWeaponDPS(state.comparisonData.a, 0, 0).paper;
  App.setThreatPreset('flak');
  const flak = App._calcWeaponDPS(state.comparisonData.a,
    state.comparisonData.targetSharp, state.comparisonData.targetBlunt).paper;
  check('threat preset populates the previously dormant target fields',
    state.comparisonData.targetSharp === 100 && state.comparisonData.targetBlunt === 36);
  check('selected armour reduces displayed weapon damage', flak < unarmoured
    && elements.comparisonAnalysis.innerHTML.includes('Raider (Flak Vest)'));
  const blunt = { type: 'melee', quality: 'normal', meleeDamageType: 'blunt', damage: 20, cooldown: 2, ap: 0 };
  check('blunt melee uses target blunt armour rather than sharp armour',
    App._calcWeaponDPS(blunt, 200, 0).paper > App._calcWeaponDPS(blunt, 0, 200).paper);
  App.updateThreatArmour('targetSharp', 500);
  check('custom threat armour is bounded and marked custom',
    state.comparisonData.targetSharp === 200 && state.comparisonData.targetPreset === 'custom');

  const helmetSlots = App._apparelSlotsFor({ layer: 'head', coverage: ['head', 'eyes', 'ears', 'mouth'] });
  check('full helmets occupy both head and eye slots',
    helmetSlots.includes('head') && helmetSlots.includes('eyes'));
  check('body coverage separates torso and leg protection',
    App._apparelCoversRegion({ type: 'armour', coverage: ['torso', 'neck'] }, 'torso')
      && !App._apparelCoversRegion({ type: 'armour', coverage: ['torso', 'neck'] }, 'legs'));
  check('Armoury exposes exactly one utility slot',
    App._LOADOUT_APPAREL_SLOTS.filter(slot => slot.belt).length === 1
      && !App._LOADOUT_APPAREL_SLOTS.some(slot => slot.key === 'belt2'));
  state.apparel = [
    { id: 'shield', name: 'Shield', type: 'utility', layer: 'belt', utilityCategory: 'shield', coverage: [] },
    { id: 'pack', name: 'Pack', type: 'utility', layer: 'belt', utilityCategory: 'active', coverage: [] },
  ];
  const renderApparelLoadout = App.renderApparelLoadout;
  App.renderApparelLoadout = () => {};
  App.updateLoadout('a', 'belt', 'shield');
  App.updateLoadout('a', 'belt', 'pack');
  check('choosing another utility replaces the existing one', state.loadout.belt === 'pack' && !('belt2' in state.loadout));

  App.renderApparelLoadout = renderApparelLoadout;
  element('apparelLoadout');
  state.apparel = [
    { id: 'torso', name: 'Torso armour', type: 'armour', layer: 'outer', quality: 'normal', coverage: ['torso'], armorSharp: 1, armorBlunt: 0.5, mass: 1 },
    { id: 'legs', name: 'Leg armour', type: 'armour', layer: 'outer', quality: 'normal', coverage: ['left_leg', 'right_leg'], armorSharp: 1, armorBlunt: 0.5, mass: 1 },
    { id: 'pack', name: 'Pack', type: 'utility', layer: 'belt', utilityCategory: 'active', coverage: [], mass: 1 },
  ];
  state.loadout = { weapon: null, torsoShell: 'torso', legsShell: 'legs', belt: 'pack' };
  const protectionCalls = [];
  const calculateLoadoutProtection = ctx.Engine.calculateLoadoutProtection;
  ctx.Engine.calculateLoadoutProtection = function(items, ap) {
    protectionCalls.push(items.map(item => item.id));
    return calculateLoadoutProtection.call(this, items, ap);
  };
  App.renderApparelLoadout();
  ctx.Engine.calculateLoadoutProtection = calculateLoadoutProtection;
  check('rendered protection includes only apparel covering the selected body region',
    protectionCalls.length === 2 && protectionCalls.every(ids => ids.length === 1 && ids[0] === 'torso')
      && elements.apparelLoadout.innerHTML.includes('Only apparel covering the selected torso region'));

  const rifle = { type: 'ranged', quality: 'normal', damage: 10, warmup: 0, cooldown: 2,
    burstCount: 1, burstTicks: 0, accuracyTouch: 1, accuracyShort: 1, accuracyMedium: 1, accuracyLong: 1, ap: 0.1 };
  const plainDps = App._calcWeaponDPS(rifle).paper;
  const fasterDps = App._calcWeaponDPS(rifle, 0, 0, { statOffsets: { rangedCooldownFactor: -0.5 } }).paper;
  const blockedDps = App._calcWeaponDPS(rifle, 0, 0, { blocksRangedOut: true }).paper;
  check('utility cooldown effects feed weapon DPS', fasterDps > plainDps);
  check('ranged-blocking utility prevents outgoing ranged DPS', blockedDps === 0);
  check('malformed utility stats render without throwing', (() => {
    try { return App._utilityStatsSummary({ type: 'utility', range: 'bad', radius: {}, statOffsets: { moveSpeed: 'bad' } })[0] === 'Passive'; }
    catch (_) { return false; }
  })());

  element('weaponModal'); element('weaponModalBody'); element('weaponModalTitle');
  const storedWeapon = { id: 'edit-weapon', name: 'Stored', type: 'ranged', damage: 10, warmup: 1, cooldown: 1,
    burstCount: 1, burstTicks: 0, accuracyTouch: 1, accuracyShort: 1, accuracyMedium: 1, accuracyLong: 1, range: 20, ap: 0.1 };
  state.weapons = [storedWeapon];
  App.openWeaponEditor(storedWeapon.id);
  App.state.weaponEditing.type = 'melee';
  App.closeWeaponEditor();
  check('cancelling weapon edits leaves stored data untouched', storedWeapon.type === 'ranged');

  element('apparelModal'); element('apparelModalBody'); element('apparelModalTitle');
  const storedApparel = { id: 'edit-apparel', name: 'Stored apparel', type: 'utility', layer: 'belt', quality: 'normal',
    coverage: [], armorSharp: 0, armorBlunt: 0, armorHeat: 0, insulationCold: 0, insulationHeat: 0, mass: 1,
    statOffsets: { mechBandwidth: 9, moveSpeed: 0.2 } };
  state.apparel = [storedApparel];
  App.openApparelEditor(storedApparel.id);
  App.state.apparelEditing.statOffsets.mechBandwidth = 1;
  App.closeApparelEditor();
  check('cancelling apparel edits isolates nested utility fields', storedApparel.statOffsets.mechBandwidth === 9);

  const field = (id, value, checked = false) => Object.assign(element(id), { value: String(value), checked });
  App.openApparelEditor(storedApparel.id);
  field('app-name', 'Stored apparel'); field('app-mod', ''); field('app-type', 'utility'); field('app-layer', 'belt');
  field('app-quality', 'normal'); field('app-mass', 1); field('app-notes', ''); field('app-stuff-based', '', false); field('app-stuff', '');
  field('app-sharp', 0); field('app-blunt', 0); field('app-heat-arm', 0); field('app-cold', 0); field('app-heat-ins', 0);
  field('app-util-cat', 'passive'); field('app-shield-max', 0); field('app-shield-rech', 0); field('app-shield-loss', 0.033);
  field('app-blocks-ranged', 'false'); field('app-charges', 0); field('app-range', 0); field('app-warmup', 0); field('app-radius', 0);
  field('app-so-rcd', -0.2); field('app-so-mcd', 0); field('app-so-acc', 0); field('app-so-aim', 0);
  App.saveApparel();
  check('utility editor preserves offsets it does not expose',
    state.apparel[0].statOffsets.mechBandwidth === 9 && state.apparel[0].statOffsets.moveSpeed === 0.2
      && state.apparel[0].statOffsets.rangedCooldownFactor === -0.2);

  const evilId = "gear');globalThis.ARMOURY_MARKER=true;//";
  const eventsAreInert = html => [...html.matchAll(/\son[a-z]+="([^"]*)"/g)]
    .every(match => !match[1].includes('ARMOURY_MARKER'));
  element('armouryContent');
  state.weapons = [{ id: evilId, name: '<img src=x onerror=1>', type: 'ranged', quality: 'normal', damage: 10,
    warmup: 1, cooldown: 1, burstCount: 1, burstTicks: 0, accuracyTouch: 1, accuracyShort: 1,
    accuracyMedium: 1, accuracyLong: 1, range: 20, ap: 0.1 }];
  App.renderArmouryList();
  check('weapon rendering treats imported IDs as inert data', eventsAreInert(elements.armouryContent.innerHTML)
    && elements.armouryContent.innerHTML.includes('data-gear-id="gear&#39;'));
  check('weapon rendering escapes imported names',
    elements.armouryContent.innerHTML.includes('&lt;img src=x onerror=1&gt;'));

  window.innerWidth = 1200;
  elements.armouryContent.clientWidth = 700;
  App.renderArmouryList();
  check('weapon layout uses the available pane width when the sidebar leaves limited space',
    elements.armouryContent.innerHTML.includes('class="widget-gear-card"')
      && !elements.armouryContent.innerHTML.includes('armoury-table--weapons'));
  elements.armouryContent.clientWidth = 1000;
  App.renderArmouryList();
  check('wide weapon layout is bounded by its dedicated scroll wrapper',
    elements.armouryContent.innerHTML.includes('class="gear-table-scroll"')
      && elements.armouryContent.innerHTML.includes('armoury-table--weapons'));

  const armouryView = element('view-armoury');
  armouryView.clientWidth = 1000;
  state.activeTab = 'armoury';
  let responsiveRenders = 0;
  App.renderArmoury = () => { responsiveRenders++; };
  App._armouryCompactLayout = false;
  App.refreshArmouryResponsiveLayout();
  armouryView.clientWidth = 700;
  App.refreshArmouryResponsiveLayout();
  App.refreshArmouryResponsiveLayout();
  check('responsive refresh renders only when the pane crosses the compact breakpoint',
    responsiveRenders === 1);

  state.weapons = Array.from({ length: 205 }, (_, index) => ({
    id: 'bulk-' + index, name: 'Bulk weapon ' + index, type: 'ranged', quality: 'normal',
    damage: 10, warmup: 1, cooldown: 1, burstCount: 1, burstTicks: 0,
    accuracyTouch: 1, accuracyShort: 1, accuracyMedium: 1, accuracyLong: 1, range: 20, ap: 0.1,
  }));
  elements.armouryContent.clientWidth = 700;
  App._armouryPage = 0;
  App.renderArmouryList();
  const firstPageCards = (elements.armouryContent.innerHTML.match(/class="widget-gear-card"/g) || []).length;
  check('large weapon catalogues keep at most one bounded page in the DOM',
    firstPageCards === 100 && elements.armouryContent.innerHTML.includes('Page 1 of 3'));
  App.setArmouryPage(2);
  const lastPageCards = (elements.armouryContent.innerHTML.match(/class="widget-gear-card"/g) || []).length;
  check('weapon pagination preserves access to the remainder of a large catalogue',
    lastPageCards === 5 && elements.armouryContent.innerHTML.includes('201-205 of 205 weapons'));

  element('apparelContent');
  armouryView.clientWidth = 1000;
  elements.apparelContent.clientWidth = 1000;
  state.apparel = [{ id: evilId, name: '<svg onload=1>', type: 'armour', layer: 'outer', quality: 'normal',
    coverage: ['<img onerror=1>'], armorSharp: 0.2, armorBlunt: 0.1, armorHeat: 0, insulationCold: 0, insulationHeat: 0, mass: 1 }];
  App.renderApparelList();
  check('apparel rendering treats imported IDs as inert data', eventsAreInert(elements.apparelContent.innerHTML));
  check('apparel rendering escapes names and unknown coverage labels',
    elements.apparelContent.innerHTML.includes('&lt;svg onload=1&gt;')
      && elements.apparelContent.innerHTML.includes('&lt;img onerror=1&gt;'));

  return { name: 'armoury UI and safety', failures, total };
};
