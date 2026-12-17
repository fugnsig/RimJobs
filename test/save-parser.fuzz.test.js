/**
 * Save-parser fuzz test.
 * Drives App.parseSaveFile (untrusted-input surface) against a real .rws plus a
 * battery of mutations - truncation, dropped/duplicated/uppercased tags, modded
 * namespaces, garbage - and asserts it never throws and always returns a sane
 * { meta, pawns[] } shape. Degrade gracefully, never crash.
 *
 * Save discovery: env RIMJOBS_SAVE=<path>, else newest .rws in the default
 * Windows saves folder. If none is found the test SKIPS (so CI without a save
 * still passes).
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { loadScripts } = require('./_harness');

const FIXTURE_SAVE = path.join(__dirname, 'fixtures', 'minimal-colony.rws');

function findSave() {
  if (process.env.RIMJOBS_SAVE && fs.existsSync(process.env.RIMJOBS_SAVE)) return process.env.RIMJOBS_SAVE;
  if (process.env.RIMJOBS_USE_LOCAL_SAVES === '1') {
    try {
      const dir = path.join(os.homedir(), 'AppData', 'LocalLow', 'Ludeon Studios',
        'RimWorld by Ludeon Studios', 'Saves');
      if (fs.existsSync(dir)) {
        const saves = fs.readdirSync(dir).filter(f => f.endsWith('.rws'))
          .map(f => ({ f, m: fs.statSync(path.join(dir, f)).mtimeMs }))
          .sort((a, b) => b.m - a.m);
        if (saves.length) {
          const candidate = path.join(dir, saves[0].f);
          fs.accessSync(candidate, fs.constants.R_OK);
          return candidate;
        }
      }
    } catch (_) {}
  }
  return fs.existsSync(FIXTURE_SAVE) ? FIXTURE_SAVE : null;
}

module.exports = async function run() {
  const savePath = findSave();
  if (!savePath) return { name: 'save parser fuzz', skipped: true, reason: 'no .rws found (set RIMJOBS_SAVE)' };

  const App = {
    _defLabel: () => null,
    _cleanModName: (x) => x,
    _defLabelOrHumanize: (x) => x,
    mapSkillDefToId: (x) => (x ? String(x).toLowerCase() : x),
  };
  const ctx = loadScripts(['data.js', 'app-save.js'], { App, document: undefined, window: undefined });
  const parse = ctx.App.parseSaveFile.bind(ctx.App);

  let failures = 0, total = 0;
  const fail = (m) => { failures++; console.log('  FAIL', m); };

  // A parse is "ok" if it returns an object exposing a pawns array and a meta
  // object, without throwing. Throwing on garbage is a robustness gap we want
  // surfaced (the app try/catches it, but graceful degradation is the goal).
  const expectGraceful = async (label, xml) => {
    total++;
    let res;
    try { res = await parse(xml); }
    catch (e) { return fail(`[${label}] threw: ${e.message}`); }
    if (!res || typeof res !== 'object') return fail(`[${label}] returned ${typeof res}`);
    if (!Array.isArray(res.pawns)) fail(`[${label}] pawns not array`);
    if (!res.meta || typeof res.meta !== 'object') fail(`[${label}] meta missing`);
    return res;
  };

  const xml = fs.readFileSync(savePath, 'utf8');
  console.log('  using save:', path.basename(savePath), '(' + (xml.length / 1e6).toFixed(1) + ' MB)');

  // -- Baseline must parse AND produce sane colonist data --
  const base = await expectGraceful('baseline', xml);
  if (base && Array.isArray(base.pawns)) {
    total++;
    const probs = [];
    if (!base.pawns.length) probs.push('no pawns parsed from a real save');
    base.pawns.slice(0, 50).forEach((p, i) => {
      if (typeof p.name !== 'string' || !p.name) probs.push(`pawn${i} bad name`);
      for (const factField of ['biologicalAgeFact', 'lifeStageDefFact',
        'slaveStatusFact', 'pawnKindDefFact', 'raceDefFact']) {
        const fact = p[factField];
        if (!fact || !['known', 'unknown'].includes(fact.state)
          || !Array.isArray(fact.evidence)) probs.push(`pawn${i} bad ${factField}`);
      }
      if (p.skills && typeof p.skills === 'object') {
        for (const k in p.skills) if (!Number.isFinite(p.skills[k])) probs.push(`pawn${i} skill ${k}=${p.skills[k]}`);
      }
    });
    if (probs.length) fail('[baseline-sanity] ' + probs.slice(0, 6).join(' | '));

    // Save-backed regression for adjacent empty ideology roles. These pawns are
    // present in the save that exposed the bug, so keep the assertions conditional
    // for CI and other local saves while retaining exact evidence when available.
    const trado = base.pawns.find(p => p.loadID === 'Thing_Human505192');
    if (trado) {
      total++;
      if (trado.ideoRole === 'shooting'
        || trado.ideoRoleDef !== 'VME_IdeoRole_Commissar'
        || trado.ideoRoleName !== 'Hatemonger') {
        fail('[ideology-role-trado] adjacent shooting role leaked onto Trado');
      }
    }
    const carob = base.pawns.find(p => p.loadID === 'Thing_Human532586');
    if (carob) {
      total++;
      if (carob.ideoRole !== 'plants'
        || carob.ideoRoleDef !== 'IdeoRole_PlantSpecialist') {
        fail('[ideology-role-carob] adjacent animal role leaked onto Carob');
      }
    }

    // Save-backed regression for the colonist with a playerSettings block but no
    // serialised displayOrder. RimWorld's Scribe default is 0, placing Crow
    // between the negative and positive display orders rather than at the end.
    const crow = base.pawns.find(p => p.loadID === 'Thing_Human526592');
    if (crow) {
      const serializedOrder = `<displayOrder>${crow.displayOrder}</displayOrder>`;
      const occurrences = xml.split(serializedOrder).length - 1;
      if (occurrences === 1) {
        const missingOrderResult = await parse(xml.replace(serializedOrder, ''));
        const changedCrow = missingOrderResult.pawns.find(p => p.loadID === crow.loadID);
        total++;
        if (!changedCrow || changedCrow.displayOrder !== 0) {
          fail('[colonist-order-missing-default] omitted displayOrder did not load as RimWorld default 0');
        }
      }
    }
  }

  // -- Animal/mech exclusion regression. A named, colony-faction ANIMAL whose own
  //    <skills>/<story> are null - but which carries a nested pawn with a real skills
  //    block - must NOT be parsed as a colonist. This reproduces the "bonded pig" leak,
  //    where matching <skills><skills> anywhere in the full block let an animal through. --
  if (base && Array.isArray(base.pawns) && base.pawns.length) {
    total++;
    const fref = base.pawns[0].factionRef;
    if (fref) {
      const animal = `<thing Class="Pawn"><def>Pig</def><id>Pig9999</id><faction>${fref}</faction>` +
        `<kindDef>Pig</kindDef><name><nick>TESTPIGZZZ</nick></name>` +
        `<story IsNull="True" /><skills IsNull="True" />` +
        `<inventory><innerContainer><innerList><thing Class="Pawn"><def>Human</def><id>Fetus9999</id>` +
        `<skills><skills><li><def>Shooting</def><level>4</level></li></skills></skills></thing>` +
        `</innerList></innerContainer></inventory></thing>`;
      const mutated = xml.replace('<thing Class="Pawn">', animal + '<thing Class="Pawn">');
      let r2; try { r2 = await parse(mutated); } catch (e) { r2 = null; }
      if (!r2 || !Array.isArray(r2.pawns)) {
        fail('[animal-exclusion] parse failed on injected animal');
      } else if (r2.pawns.some(p => /TESTPIGZZZ/.test(p.name || '') || p.kindDef === 'Pig')) {
        fail('[animal-exclusion] a colony animal was parsed as a colonist');
      } else if (r2.pawns.length !== base.pawns.length) {
        fail(`[animal-exclusion] pawn count changed (${base.pawns.length} -> ${r2.pawns.length}) when an animal was injected`);
      }
    }
  }

  // -- Mutations --
  await expectGraceful('empty-string', '');
  await expectGraceful('garbage', 'not xml at all <<< %%%    >>>');
  await expectGraceful('header-only', xml.slice(0, 5000));
  await expectGraceful('truncated-50pct', xml.slice(0, Math.floor(xml.length / 2)));
  await expectGraceful('truncated-mid-tag', xml.slice(0, Math.floor(xml.length * 0.73) - 7));
  await expectGraceful('drop-all-li', xml.replace(/<li>/g, '').replace(/<\/li>/g, ''));
  await expectGraceful('drop-close-tags', xml.replace(/<\/(name|nick|first|last|def|level)>/g, ''));
  await expectGraceful('uppercase-tags', xml.slice(0, 200000).replace(/<(\/?)([a-z])/g, (m, s, c) => '<' + s + c.toUpperCase()));
  await expectGraceful('modded-namespaces', xml.replace(/<def>([^<]+)<\/def>/g, '<def>SomeMod.$1_Patched</def>').slice(0, 2000000));
  await expectGraceful('duplicate-pawns-block', (() => {
    const m = xml.match(/<pawns>[\s\S]*?<\/pawns>/);
    return m ? xml.replace(m[0], m[0] + m[0]) : xml.slice(0, 1000000);
  })());
  await expectGraceful('nested-unbalanced', xml.slice(0, 500000) + '<li><li><def><name>');

  // -- DLC absence: removing a DLC's data must not crash, and colonists must
  //    still parse (only the DLC-specific fields go missing). Simulates players
  //    who own no DLC, or just one. --
  const expectPawns = async (label, x) => {
    const res = await expectGraceful(label, x);
    total++;
    if (res && Array.isArray(res.pawns) && base && base.pawns && base.pawns.length && !res.pawns.length) {
      fail(`[${label}] lost all colonists when this DLC's data was removed`);
    }
    return res;
  };
  const stripIdeology = (s) => s.replace(/<ideoManager>[\s\S]*?<\/ideoManager>/g, '').replace(/<ideo>[\s\S]*?<\/ideo>/g, '');
  const stripBiotech = (s) => s.replace(/<genes>[\s\S]*?<\/genes>/g, '').replace(/<xenotype[A-Za-z]*>[\s\S]*?<\/xenotype[A-Za-z]*>/g, '');
  const stripRoyalty = (s) => s.replace(/<royalty>[\s\S]*?<\/royalty>/g, '').replace(/<royalTitle>[\s\S]*?<\/royalTitle>/g, '');

  await expectPawns('no-ideology', stripIdeology(xml));
  await expectPawns('no-biotech', stripBiotech(xml));
  await expectPawns('no-royalty', stripRoyalty(xml));
  await expectPawns('vanilla-only', stripRoyalty(stripBiotech(stripIdeology(xml))));

  // -- Game-version drift: the parser must never gate or crash on the version
  //    string (old, newer, weird, or missing). Colonists still parse since the
  //    <thing Class="Pawn"> structure is stable across 1.x. --
  await expectPawns('old-version', xml.replace(/<gameVersion>[^<]*<\/gameVersion>/, '<gameVersion>1.0.2408 rev726</gameVersion>'));
  await expectPawns('future-version', xml.replace(/<gameVersion>[^<]*<\/gameVersion>/, '<gameVersion>1.9.9999 rev1</gameVersion>'));
  await expectGraceful('weird-version', xml.replace(/<gameVersion>[^<]*<\/gameVersion>/, '<gameVersion>banana</gameVersion>'));
  await expectGraceful('no-version', xml.replace(/<gameVersion>[\s\S]*?<\/gameVersion>/, ''));

  // C5 raw SkillRecord preservation. Inject one complete synthetic human pawn
  // so exact SkillDef identities and omitted/defaulted fields are deterministic.
  if (base && base.pawns && base.pawns.length) {
    total++;
    const injected = `<li><def>C5_ZeroSkill</def><level>0</level><passion>Major</passion></li>`
      + `<li><def>C5_TwentySkill</def><level>20</level></li>`
      + `<li><def>C5_DefaultSkill</def><passion>Minor</passion></li>`
      + `<li><def>C5_ModdedSkill</def><level>not-a-number</level><passion>VSE_Critical</passion></li>`;
    const mutated = xml.replace(/<skills>\s*<skills>/g, match => match + injected);
    let parsed;
    try { parsed = await parse(mutated); } catch (e) { parsed = null; }
    const pawn = parsed && parsed.pawns.find(item =>
      item.rawSkillRecords && item.rawSkillRecords.C5_ZeroSkill);
    const records = pawn && pawn.rawSkillRecords;
    if (!records
      || records.C5_ZeroSkill.recordPresence !== 'present'
      || records.C5_ZeroSkill.levelInt !== 0
      || records.C5_ZeroSkill.rawPassionIdentity !== 'Major'
      || records.C5_TwentySkill.levelInt !== 20
      || records.C5_TwentySkill.passionFieldPresent !== false
      || records.C5_TwentySkill.rawPassionIdentity !== 'None'
      || records.C5_DefaultSkill.levelFieldPresent !== false
      || records.C5_DefaultSkill.levelInt !== 0
      || records.C5_ModdedSkill.levelState !== 'unknown'
      || records.C5_ModdedSkill.rawPassionIdentity !== 'VSE_Critical'
      || JSON.stringify(records).includes('runtimeDefaulted')) {
      fail('[c5-skill-records] raw SkillRecord contract was not preserved');
    }
  }

  // C5 typed applicability observations. A non-null override proves a gene is
  // inactive, while a null override alone is not promoted to Gene.Active=true.
  // Trait suppression is serialized directly and may therefore be known.
  if (base && base.pawns && base.pawns.length) {
    total++;
    const pawn = base.pawns.find(item => Array.isArray(item.geneRuntimeFacts)
      && item.geneRuntimeFacts.length) || base.pawns[0];
    const geneFacts = pawn.geneRuntimeFacts || [];
    const traitFacts = pawn.traitRuntimeFacts || [];
    const badGene = geneFacts.some(fact => !fact.geneDefId
      || !fact.active || !['known', 'unknown'].includes(fact.active.state)
      || (fact.overrideState === 'known' && fact.overriddenByGeneId
        && !(fact.active.state === 'known' && fact.active.value === false))
      || (fact.overriddenByGeneId == null && fact.active.value === true));
    const badTrait = traitFacts.some(fact => !fact.traitDefId
      || !Number.isInteger(fact.degree)
      || !fact.suppression || !['known', 'unknown'].includes(fact.suppression.state));
    if (badGene || badTrait || !base.meta.dlcActiveFacts
      || !base.meta.dlcActiveFacts.Biotech || !base.meta.dlcActiveFacts.Anomaly) {
      fail('[c5-runtime-applicability] typed gene/trait/DLC observations were not preserved');
    }
  }

  // The post-parse workflow must not combine a large parsed save with the
  // global mod-label scan. It must release its lock and surface preview errors.
  const checkFlow = (label, condition) => {
    total++;
    if (!condition) fail(label);
  };
  let labelScans = 0, previews = 0, releases = 0, importError = null;
  const crashProbes = [];
  ctx.document = { getElementById: () => null };
  ctx.window = {
    overlay: {
      async openSaveFile() { return { xml: '<savegame />', filePath: 'test.rws' }; },
      onDefLabelProgress() {}
    }
  };
  ctx.App.state = { pawns: [], settings: {} };
  ctx.App._defLabels = null;
  ctx.App._acquireIO = () => true;
  ctx.App._releaseIO = () => { releases++; };
  ctx.App._ensureDefLabels = async () => { labelScans++; };
  ctx.App._defLabel = () => null;
  ctx.App._crashProbe = async (eventName, details) => { crashProbes.push({ eventName, details }); };
  ctx.App._showScanToast = () => {};
  ctx.App._updateScanToast = () => {};
  ctx.App._closeScanToast = () => {};
  ctx.App.parseSaveFile = async () => ({
    meta: { storyteller: 'TestStoryteller', storytellerClean: 'Test storyteller' },
    pawns: [{ name: 'Test pawn', selected: true }]
  });
  ctx.App.renderSaveImportPreview = () => { previews++; };
  ctx.App._showSaveImportError = (message) => { importError = message; };

  await ctx.App.importSaveFile();
  checkFlow('[save-import] parsed save did not reach preview', previews === 1);
  checkFlow('[save-import] global def-label scan was started', labelScans === 0);
  checkFlow('[save-import] I/O lock was not released', releases === 1);
  checkFlow('[save-import] successful preview reported an error', importError === null);
  checkFlow('[save-import] diagnostic phase order is incomplete',
    ['save.import-start', 'save.import-picker-open', 'save.import-file-descriptor',
      'save.import-file-received',
      'save.import-parse-start', 'save.import-parse-complete',
      'save.import-preview-start', 'save.import-preview-complete']
      .every((eventName, index) => crashProbes[index] && crashProbes[index].eventName === eventName));

  ctx.App.renderSaveImportPreview = () => { throw new Error('preview failure'); };
  await ctx.App.importSaveFile();
  checkFlow('[save-import] preview failure was not surfaced',
    importError === 'Save parsed, but the import preview could not be displayed.');

  const saveSource = fs.readFileSync(path.join(__dirname, '..', 'files', 'app-save.js'), 'utf8');
  const importStart = saveSource.indexOf('async importSaveFile()');
  const importEnd = saveSource.indexOf('// Show the save-import modal', importStart);
  const importHandler = importStart >= 0 && importEnd > importStart
    ? saveSource.slice(importStart, importEnd) : '';
  checkFlow('[save-import] raw XML is not released after parsing',
    /finally\s*\{[\s\S]*Perf\._activeOp\s*=\s*null;[\s\S]*xml\s*=\s*null;/.test(importHandler));

  // The native picker must remain independent from the non-focusable overlay.
  const mainSource = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const dialogStart = mainSource.indexOf("ipcMain.handle('open-save-file'");
  const dialogEnd = mainSource.indexOf("ipcMain.handle('read-save-file'", dialogStart);
  const dialogHandler = dialogStart >= 0 && dialogEnd > dialogStart
    ? mainSource.slice(dialogStart, dialogEnd) : '';
  checkFlow('[save-dialog] open-save-file handler missing', dialogHandler.length > 0);
  checkFlow('[save-dialog] picker is still parented to the non-focusable overlay',
    /dialog\.showOpenDialog\(dialogOptions\)/.test(dialogHandler)
      && !/dialog\.showOpenDialog\(win\s*,/.test(dialogHandler));
  checkFlow('[save-dialog] overlay is not lowered before the picker',
    dialogHandler.indexOf('win.setAlwaysOnTop(false)') >= 0
      && dialogHandler.indexOf('win.setAlwaysOnTop(false)') < dialogHandler.indexOf('dialog.showOpenDialog(dialogOptions)'));
  checkFlow('[save-dialog] overlay state is not restored in finally',
    /finally\s*\{[\s\S]*win\.showInactive\(\)[\s\S]*win\.setAlwaysOnTop\(alwaysOnTop, 'screen-saver'\)[\s\S]*forceTaskbar\(\)/.test(dialogHandler));

  const preloadSource = fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf8');
  checkFlow('[crash-report] renderer bridge missing',
    /recordCrashProbe:\s*\(eventName, details\)\s*=>\s*ipcRenderer\.invoke\('record-crash-probe'/.test(preloadSource));
  checkFlow('[crash-report] bounded rotation missing',
    /CRASH_REPORT_MAX_BYTES\s*=\s*256\s*\*\s*1024/.test(mainSource)
      && /CRASH_REPORT_KEEP_BYTES\s*=\s*128\s*\*\s*1024/.test(mainSource)
      && /currentSize\s*\+\s*Buffer\.byteLength\(line, 'utf8'\)\s*>\s*CRASH_REPORT_MAX_BYTES/.test(mainSource));
  checkFlow('[crash-report] sensitive detail filter missing',
    /path\|filename\|xml\|clipboard\|content\|savetext/i.test(mainSource));
  checkFlow('[crash-report] process termination probes missing',
    mainSource.includes("process.on('uncaughtExceptionMonitor'")
      && mainSource.includes("app.on('child-process-gone'")
      && mainSource.includes("win.webContents.on('render-process-gone'"));
  checkFlow('[graphics-recovery] safe mode is not enabled before Electron ready',
    /GPU_SAFE_MODE_ACTIVE[\s\S]*app\.disableHardwareAcceleration\(\)/.test(mainSource)
      && mainSource.indexOf('app.disableHardwareAcceleration()') < mainSource.indexOf('function createWindow()'));
  checkFlow('[graphics-recovery] prior GPU-linked OOM is not detected',
    /priorReportShowsGpuLinkedOom/.test(mainSource)
      && /state\.gpuFailures\s*>=\s*2/.test(mainSource)
      && /prior-session-gpu-linked-oom/.test(mainSource));
  checkFlow('[graphics-recovery] repeated GPU failure marker is missing',
    /GPU_CRASH_WINDOW_MS\s*=\s*30000/.test(mainSource)
      && /recentGpuCrashTimes\.length\s*>=\s*2/.test(mainSource)
      && /repeated-gpu-process-failure/.test(mainSource));
  checkFlow('[graphics-recovery] OOM dialog does not offer a safe restart',
    /rendererOomAfterGpuFailures/.test(mainSource)
      && /Restart Safely/.test(mainSource)
      && /restartInGpuSafeMode/.test(mainSource));

  const editorSource = fs.readFileSync(path.join(__dirname, '..', 'files', 'app-editors.js'), 'utf8');
  const appSource = fs.readFileSync(path.join(__dirname, '..', 'files', 'app.js'), 'utf8');
  checkFlow('[background-scan] low-memory main-process guard missing',
    /scan-trait-gene-defs', async \(event, dirPath, options\)/.test(mainSource)
      && /options && options\.background/.test(mainSource)
      && /os\.freemem\(\)/.test(mainSource)
      && /skippedLowMemory: true/.test(mainSource));
  checkFlow('[background-scan] equipment phase low-memory guard missing',
    /scan-mod-equipment', async \(event, installPath, options\)/.test(mainSource)
      && mainSource.includes('background-equipment-scan.skipped-low-memory'));
  checkFlow('[background-scan] skipped definition scan still permits equipment scan',
    /merged && merged\.skippedLowMemory\) return;/.test(editorSource)
      && /scanTraitGeneDefs\(dirPath, \{ background: bg \}\)/.test(editorSource));
  checkFlow('[background-scan] startup delay remains too aggressive',
    /setTimeout\(warm, 15000\)/.test(appSource)
      && /setTimeout\(warm, 20000\)/.test(appSource));
  checkFlow('[save-import] final apply and render probes missing',
    saveSource.includes('save.import-apply-start')
      && saveSource.includes('save.import-state-applied')
      && saveSource.includes('save.import-render-start')
      && saveSource.includes('save.import-render-complete'));

  return { name: 'save parser fuzz', failures, total };
};
