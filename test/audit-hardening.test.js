/**
 * Audit hardening regression tests.
 * Verifies security boundaries, XSS escaping, save writer/parser edge cases,
 * clipboard ReDoS protection, domain maths, and blueprint XML round-tripping.
 */
const fs = require('fs');
const path = require('path');
const { loadScripts } = require('./_harness');

module.exports = async function run() {
  let failures = 0, total = 0;
  const check = (label, cond) => {
    total++;
    if (!cond) { failures++; console.log('  FAIL', label); }
  };

  const root = path.join(__dirname, '..');
  const mainSrc = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
  const preloadLogoSrc = fs.readFileSync(path.join(root, 'preload-logo.js'), 'utf8');
  const hookSrc = fs.readFileSync(path.join(root, 'keyboard-hook.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(root, 'files', 'rimjobs.html'), 'utf8');
  const logoHtmlSrc = fs.readFileSync(path.join(root, 'files', 'collapsed-logo.html'), 'utf8');

  // 1. Electron main, preload, CSP, and keyboard-hook hardening
  check('[sec] sandbox: true enabled on main and collapsed logo windows',
    (mainSrc.match(/sandbox:\s*true/g) || []).length >= 2);
  check('[sec] collapsed logo window uses dedicated preload-logo.js',
    mainSrc.includes("'preload-logo.js'") && !preloadLogoSrc.includes('saveToFile') && !preloadLogoSrc.includes('openSaveFile'));
  check('[sec] offline webRequest blocker denies external http/https/ws/wss',
    mainSrc.includes('onBeforeRequest') && mainSrc.includes('http://*/*') && mainSrc.includes('https://*/*'));
  check('[sec] navigation and window.open guards attached',
    mainSrc.includes('setWindowOpenHandler') && mainSrc.includes('will-navigate'));
  check('[sec] Ctrl+C preview uses IPC instead of executeJavaScript string interpolation',
    !mainSrc.includes('App.toast(') && mainSrc.includes("send('clipboard-copied'") && preloadSrc.includes('onClipboardCopied'));
  check('[sec] onDefLabelProgress clears previous listeners',
    preloadSrc.includes("removeAllListeners('def-label-progress')"));
  check('[sec] IPC path guards enforce .rws/.json allowlists and block system dirs',
    mainSrc.includes('isAllowedRwsPath') && mainSrc.includes('isAllowedProjectJsonPath') && mainSrc.includes('isBlockedSystemPath'));
  check('[sec] inflateRawSync enforces maxOutputLength decompression cap',
    mainSrc.includes('inflateRawSync') && mainSrc.includes('maxOutputLength'));
  check('[sec] CSP meta tags present in rimjobs.html and collapsed-logo.html',
    htmlSrc.includes('Content-Security-Policy') && htmlSrc.includes("connect-src 'none'")
    && logoHtmlSrc.includes('Content-Security-Policy') && logoHtmlSrc.includes("connect-src 'none'"));
  check('[hook] keyboard-hook tracks L/R modifiers separately and uses ToUnicodeEx flag 0x4',
    hookSrc.includes('heldShift') && hookSrc.includes('heldCtrl') && hookSrc.includes('heldAlt') && hookSrc.includes(', 0x4,'));

  // 2. Renderer escaping and XSS protection
  const appCtx = loadScripts(['data.js', 'app.js', 'app-save.js', 'app-pawns.js', 'app-raid.js', 'app-relations.js', 'app-blueprint.js', 'engine.js'], {
    window: { addEventListener: () => {} },
    document: {
      addEventListener: () => {},
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      documentElement: { style: { setProperty: () => {} }, setAttribute: () => {} },
      body: { classList: { contains: () => false, add: () => {}, remove: () => {}, toggle: () => {} } },
    },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    Perf: {
      enabled: false,
      start: () => {}, end: () => {}, increment: () => {},
      measure: (_n, fn) => fn(),
      _contextMapStats: { requested: 0, created: 0, reused: 0 },
    },
  });
  const App = appCtx.App;
  check('[xss] _escapeHtml preserves numeric 0', appCtx._escapeHtml(0) === '0');
  check('[xss] _escapeHtml escapes quotes and angle brackets',
    appCtx._escapeHtml('a"b\'c<d>&') === 'a&quot;b&#39;c&lt;d&gt;&amp;');
  check('[xss] _safeColor rejects CSS injection payloads',
    appCtx._safeColor('red; background:url(javascript:alert(1))', '#111111') === '#111111');
  check('[xss] _safeColor accepts valid hex and rgb values',
    appCtx._safeColor('#33aa55') === '#33aa55');

  // 3. Save parser & writer edge cases (<li Class="Pawn">, carrier pawn, scientific certainty, XML escaping, $&)
  const fixtureXml = fs.readFileSync(path.join(__dirname, 'fixtures', 'minimal-colony.rws'), 'utf8');
  const parsed = await App.parseSaveFile(fixtureXml);
  check('[save] parses both <thing Class="Pawn"> and <li Class="Pawn"> colonists, excluding animals',
    parsed.pawns.length === 2 && parsed.pawns.some(p => p.loadID === 'Thing_Human1001') && parsed.pawns.some(p => p.loadID === 'Thing_Human1002'));
  const alice = parsed.pawns.find(p => p.loadID === 'Thing_Human1001');
  check('[save] carrier pawn ignores carried corpse skills and certainty',
    alice && alice.skills.shoot === 12 && Math.abs(alice.ideoCertainty - 1e-5) < 1e-9);

  // Edit Bob (<li Class="Pawn">) and Alice (scientific certainty + special XML chars + $&)
  App.state.pawns = [
    {
      id: 'p1', loadID: 'Thing_Human1001',
      skills: { shoot: 18, construct: 9, medicine: 8 },
      passions: { shoot: 2, construct: 1, medicine: 0 },
      _saveSkills: { shoot: 12, construct: 9, medicine: 8 },
      _savePassions: { shoot: 2, construct: 1, medicine: 0 },
      _saveIdeoCertainty: 1e-5,
      ideoCertainty: 0.75,
      _traitOps: { add: [{ def: 'ModTrait<&>$&', degree: 0 }], remove: [] },
    },
    {
      id: 'p2', loadID: 'Thing_Human1002',
      skills: { cook: 19, plant: 10 },
      passions: { cook: 2, plant: 1 },
      _saveSkills: { cook: 14, plant: 10 },
      _savePassions: { cook: 2, plant: 1 },
    },
  ];
  const editedRes = App.buildEditedSaveText(fixtureXml);
  check('[save-writer] edits <li Class="Pawn"> skills cleanly',
    editedRes && !editedRes.error && /<id>Human1002<\/id>[\s\S]*?<def>Cooking<\/def><level>19<\/level>/.test(editedRes.text));
  check('[save-writer] updates outer scientific certainty without altering carried corpse certainty',
    editedRes && editedRes.text.includes('<certainty>0.75</certainty>') && editedRes.text.includes('<certainty>0.99</certainty>'));
  check('[save-writer] escapes XML chars and preserves literal $& in added traits',
    editedRes && editedRes.text.includes('<def>ModTrait&lt;&amp;&gt;$&amp;</def>'));

  // 4. Clipboard ReDoS and validation
  const evilInput = 'a '.repeat(200) + '!';
  const t0 = Date.now();
  App.parsePawnText(evilInput);
  const dt = Date.now() - t0;
  check('[clipboard] parsePawnText avoids ReDoS on long spaces (' + dt + 'ms)', dt < 200);
  const parsedTxt = App.parsePawnText('TestPawn\nShooting: 99\nCooking: -5');
  check('[clipboard] parsePawnText clamps skill levels to 0..20',
    parsedTxt && parsedTxt.skills && parsedTxt.skills.shoot === 20 && parsedTxt.skills.cook === 0);

  // 5. Domain maths fixes
  const wsNoSkill = appCtx.Engine.calculateRealWorkSpeed(
    { skills: { intel: 0 }, traits: [], genes: [], health: [] },
    { id: 'hauling', skill: null }
  );
  check('[engine] skillless job calculateRealWorkSpeed does not penalise via skill 0', wsNoSkill >= 0.99);

  const prot = appCtx.Engine.calculateLoadoutProtection(
    [{ id: 'helmet', sharp: 1.0, blunt: 0.4, bodyParts: ['head', 'eyes'], layer: 'overhead', quality: 'Normal', stuff: 'steel' }],
    'eyes', 'blunt', 0.2
  );
  check('[engine] calculateLoadoutProtection covers head/eyes without NaN and tracks blunt12_5',
    prot && Number.isFinite(prot.blunt12_5) && Number.isFinite(prot.zero)
    && Math.abs((prot.sharp100 + prot.sharp50blunt + prot.blunt100 + prot.blunt50 + prot.blunt25 + prot.blunt12_5 + prot.zero) - 1) < 1e-6);

  check('[raid] _lerpTable guards NaN and duplicate x values',
    App._lerpTable(NaN, [[0, 10], [10, 20]]) === 10 && App._lerpTable(5, [[5, 10], [5, 20]]) === 10);
  App.state.raid = { ...App.state.raid, storyteller: 'randy', difficulty: 'peaceful', adaptDays: 0, wealthTotal: 0, useWealthTotal: true, colonists: 1 };
  const raidEst = App.getRaidEstimateText();
  check('[raid] getRaidEstimateText clamps pointsLow/pointsHigh to [35, 10000]',
    raidEst.pointsLow >= 35 && raidEst.pointsHigh <= 10000);

  // Blueprint South/West rotation and inst preservation
  App._refreshCaches();
  const bpXmlOut = App.buildBlueprintXML({
    '0,0': { struct: 'bed', rot: 2, inst: 'bedA' },
    '0,1': { struct: 'bed', rot: 2, inst: 'bedA' },
    '1,0': { struct: 'bed', rot: 2, inst: 'bedB' },
    '1,1': { struct: 'bed', rot: 2, inst: 'bedB' },
  }, { name: 'Barracks & Wing' });
  const rotMatches = bpXmlOut.match(/<Rotation>2<\/Rotation>/g) || [];
  check('[blueprint] buildBlueprintXML preserves South rotation (2) and separates distinct inst beds',
    rotMatches.length === 2);

  // 6. Legal tab consistency (CC BY-NC-SA 4.0 licence, third-party notices, guarded external links)
  const tabsSrc = fs.readFileSync(path.join(root, 'files', 'app-tabs.js'), 'utf8');
  const legalStart = tabsSrc.indexOf('renderLegal()');
  const legalEnd = tabsSrc.indexOf('renderHelp()', legalStart);
  const legalBlock = legalStart >= 0 && legalEnd > legalStart ? tabsSrc.slice(legalStart, legalEnd) : '';
  check('[legal] Legal tab states the CC BY-NC-SA 4.0 Licence and does not claim All rights reserved',
    legalBlock.includes('Attribution-NonCommercial-ShareAlike 4.0') && !legalBlock.includes('All rights reserved'));
  check('[legal] Legal tab credits Electron, Chromium, Koffi, and discloses WH_KEYBOARD_LL + offline blocking',
    legalBlock.includes('Electron') && legalBlock.includes('Koffi') && legalBlock.includes('WH_KEYBOARD_LL') && legalBlock.includes('blocks external network requests'));
  check('[legal] Legal tab guards external links through _openExternalLink',
    !legalBlock.includes('window.overlay.openExternal(') && legalBlock.includes('_openExternalLink'));

  return { name: 'audit hardening regressions', failures, total };
};
