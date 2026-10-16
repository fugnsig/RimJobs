/**
 * Stress test for the NON-BLOCKING scan/import path (multitasking guardrails).
 * Drives the real App._mergeScannedTraitsGenes with a mocked overlay + DOMParser
 * and asserts the guard rails hold when the user does things mid-scan:
 *   - a second scan/import while one runs is REJECTED (single-flight lock), and
 *     the lock is always released afterwards (success, error, throw, garbage)
 *   - the user's existing custom traits/genes/backstories are never lost
 *   - state the user mutates DURING a scan survives the merge
 *   - _isUserTyping() correctly reports when the user is editing a field
 *   - the merge never throws on garbage / error / rejected scans
 */
const { loadScripts } = require('./_harness');
const { DOMParser: XmlDOMParser } = require('@xmldom/xmldom');

// Minimal querySelector polyfill over @xmldom/xmldom (tag, "a > b", "a, b").
function elementChildren(n){const o=[];const c=n.childNodes;if(c)for(let i=0;i<c.length;i++)if(c[i].nodeType===1)o.push(c[i]);return o;}
function descendants(n,t){const o=[];const e=n.getElementsByTagName(t);for(let i=0;i<e.length;i++)o.push(e[i]);return o;}
function selectAll(n,s){s=String(s).trim();
  if(s.indexOf(',')>=0){let a=[];for(const p of s.split(','))a=a.concat(selectAll(n,p.trim()));return a;}
  if(s.indexOf('>')>=0){const p=s.split('>').map(x=>x.trim());let r=[];for(const ae of descendants(n,p[0]))r=r.concat(elementChildren(ae).filter(c=>c.tagName===p[1]));return r;}
  return descendants(n,s);}
function patch(o){let p=Object.getPrototypeOf(o);while(p){if(!p.__q&&typeof p.getElementsByTagName==='function'){p.__q=1;p.querySelectorAll=function(s){return selectAll(this,s);};p.querySelector=function(s){const m=selectAll(this,s);return m.length?m[0]:null;};if(!Object.getOwnPropertyDescriptor(p,'children'))Object.defineProperty(p,'children',{get(){return elementChildren(this);},configurable:true});}p=Object.getPrototypeOf(p);}}
const SILENT={errorHandler:function(){},locator:{}};
function DOMParserShim(){}
DOMParserShim.prototype.parseFromString=function(s,t){const d=new XmlDOMParser(SILENT).parseFromString(String(s||''),t||'text/xml');patch(d);if(d.documentElement)patch(d.documentElement);return d;};

module.exports = async function run() {
  let failures = 0, total = 0;
  const fail = (m) => { failures++; console.log('  FAIL', m); };
  const ok = (c, m) => { total++; if (!c) fail(m); };

  const docStub = { getElementById: () => null, createElement: () => ({ style: {}, appendChild() {}, querySelectorAll: () => [] }), querySelectorAll: () => [], head: { appendChild() {} }, body: { appendChild() {} }, activeElement: null };
  const ctx = loadScripts(['data.js', 'app-editors.js', 'app-pawns.js'], {
    DOMParser: DOMParserShim,
    document: docStub,
    window: {},
    App: { state: {} },
    setTimeout: setTimeout, clearTimeout: clearTimeout, // vm sandbox lacks timers
  });
  const App = ctx.App;
  // Neutralise UI side-effects; keep the real lock + parse/merge logic.
  ['_showScanToast', '_updateScanToast', '_closeScanToast', 'triggerAutoSave', 'renderAll',
    '_invalidateBsCache', 'toast', 'openBackstoryPicker', 'openTraitEditor'].forEach(m => { App[m] = () => {}; });
  const freshState = () => ({ customTraits: {}, customGenes: {}, customBackstories: {}, backstoryStories: {}, backstoryStoriesByTitle: {}, prostheticEfficiency: {}, settings: {} });
  App.state = freshState();

  const goodResult = () => ({
    traitsXml: '<Defs><TraitDef><defName>ModTraitX</defName><degreeDatas><li><label>zesty</label><degree>1</degree></li></degreeDatas></TraitDef></Defs>',
    genesXml: '<Defs><GeneDef><defName>ModGeneY</defName><label>fuzzgene</label><displayCategory>Misc</displayCategory></GeneDef></Defs>',
    backstoriesXml: '<Defs><BackstoryDef><defName>ModBs1</defName><slot>Childhood</slot><title>wanderer</title><description>[PAWN_nameDef] roamed.</description></BackstoryDef></Defs>',
    hediffsXml: '<Defs><HediffDef><defName>ModArm</defName><label>mod arm</label><addedPartProps><partEfficiency>1.4</partEfficiency></addedPartProps></HediffDef></Defs>',
    totalScanned: 50,
  });

  let scanCalls = 0, behavior = 'ok', mutateDuringScan = null, scanDelay = 5;
  ctx.window.overlay = {
    onTraitGeneScanProgress: () => {},
    scanTraitGeneDefs: async () => {
      scanCalls++;
      await new Promise(r => setTimeout(r, scanDelay));
      if (mutateDuringScan) mutateDuringScan();
      if (behavior === 'throw') throw new Error('boom');
      if (behavior === 'error') return { error: 'bad path' };
      if (behavior === 'garbage') return { traitsXml: '<bad', genesXml: null, backstoriesXml: 'nonsense', hediffsXml: '', totalScanned: 0 };
      return goodResult();
    },
  };

  // ── Lock primitives ──
  App._ioBusy = null;
  ok(App._acquireIO('A') === true, '[lock] acquire when free');
  ok(App._acquireIO('B') === false, '[lock] acquire blocked when busy');
  ok(App._ioBusy === 'A', '[lock] holds first label');
  App._releaseIO();
  ok(App._ioBusy === null, '[lock] release clears');
  ok(App._acquireIO('C') === true, '[lock] re-acquire after release');
  App._releaseIO();

  // ── _isUserTyping ──
  docStub.activeElement = { tagName: 'INPUT' };
  ok(App._isUserTyping() === true, '[typing] INPUT');
  docStub.activeElement = { tagName: 'TEXTAREA' };
  ok(App._isUserTyping() === true, '[typing] TEXTAREA');
  docStub.activeElement = { tagName: 'DIV', isContentEditable: false };
  ok(App._isUserTyping() === false, '[typing] DIV not editing');
  docStub.activeElement = { tagName: 'DIV', isContentEditable: true };
  ok(App._isUserTyping() === true, '[typing] contenteditable');
  docStub.activeElement = null;
  ok(App._isUserTyping() === false, '[typing] no focus');

  // ── Basic merge adds scanned data, releases lock ──
  App.state = freshState();
  scanCalls = 0; behavior = 'ok';
  let r = await App._mergeScannedTraitsGenes('C:/fake');
  ok(!r.error, '[basic] no error');
  ok(r.traitsAdded >= 1 && r.genesAdded >= 1 && r.backstoriesAdded >= 1, '[basic] added trait/gene/backstory, got ' + JSON.stringify(r));
  ok(Object.keys(App.state.prostheticEfficiency).length >= 1, '[basic] prosthetic eff recorded');
  ok(App._ioBusy === null, '[basic] lock released');
  ok(Object.keys(App.state.backstoryStories).length >= 1, '[basic] backstory story stored');

  // ── User's existing customs are never clobbered ──
  App.state = freshState();
  App.state.customTraits = { user_t: { id: 'user_t', label: 'My Trait', skillMods: { shoot: 4 } } };
  App.state.customGenes = { user_g: { id: 'user_g', label: 'My Gene', category: 'Mine' } };
  App.state.customBackstories = { user_b: { id: 'user_b', slot: 'adult', title: 'My BS', skills: {} } };
  const beforeT = JSON.stringify(App.state.customTraits.user_t);
  const beforeG = JSON.stringify(App.state.customGenes.user_g);
  const beforeB = JSON.stringify(App.state.customBackstories.user_b);
  await App._mergeScannedTraitsGenes('C:/fake');
  ok(JSON.stringify(App.state.customTraits.user_t) === beforeT, '[preserve] user trait untouched');
  ok(JSON.stringify(App.state.customGenes.user_g) === beforeG, '[preserve] user gene untouched');
  ok(JSON.stringify(App.state.customBackstories.user_b) === beforeB, '[preserve] user backstory untouched');
  ok(Object.keys(App.state.customTraits).length >= 2, '[preserve] scanned added alongside user trait');

  // ── Concurrency: a second scan while one runs is rejected, scan only fires once ──
  App.state = freshState();
  scanCalls = 0; behavior = 'ok'; scanDelay = 15;
  const p1 = App._mergeScannedTraitsGenes('C:/one');
  const p2 = App._mergeScannedTraitsGenes('C:/two'); // should bounce off the lock immediately
  const [r1, r2] = await Promise.all([p1, p2]);
  ok(!r1.error, '[concurrent] first succeeds');
  ok(r2.error === 'busy', '[concurrent] second rejected as busy');
  ok(scanCalls === 1, '[concurrent] scan IPC called once, got ' + scanCalls);
  ok(App._ioBusy === null, '[concurrent] lock released after both');
  // a fresh scan works again after the lock clears
  scanCalls = 0; const r3 = await App._mergeScannedTraitsGenes('C:/three');
  ok(!r3.error && scanCalls === 1, '[concurrent] new scan works after release');
  scanDelay = 5;

  // ── User mutates state DURING the scan: their change survives, scan still merges ──
  App.state = freshState();
  behavior = 'ok';
  mutateDuringScan = () => { App.state.customTraits.injected = { id: 'injected', label: 'Injected mid-scan', skillMods: {} }; };
  r = await App._mergeScannedTraitsGenes('C:/race');
  mutateDuringScan = null;
  ok(App.state.customTraits.injected && App.state.customTraits.injected.label === 'Injected mid-scan', '[race] mid-scan user mutation preserved');
  ok(Object.keys(App.state.customTraits).length >= 2, '[race] scanned trait merged alongside');

  // ── Garbage / error / throw: never crash, always release the lock ──
  for (const b of ['garbage', 'error', 'throw']) {
    App.state = freshState();
    behavior = b;
    let rr, threw = false;
    try { rr = await App._mergeScannedTraitsGenes('C:/' + b); }
    catch (e) { threw = true; }
    ok(!threw, `[robust:${b}] merge did not throw`);
    if (b === 'garbage') ok(rr && !rr.error, `[robust:${b}] garbage parsed without error`);
    else ok(rr && rr.error, `[robust:${b}] returns error result`);
    ok(App._ioBusy === null, `[robust:${b}] lock released`);
  }
  behavior = 'ok';

  // ── Hammer: many sequential scans never leak the lock or throw ──
  App.state = freshState();
  for (let i = 0; i < 40; i++) {
    behavior = ['ok', 'garbage', 'error', 'throw'][i % 4];
    try { await App._mergeScannedTraitsGenes('C:/h' + i); } catch (_) { fail('[hammer] threw at ' + i); }
    total++; if (App._ioBusy !== null) fail('[hammer] lock leaked at iter ' + i + ' (' + behavior + ')');
  }
  behavior = 'ok';
  ok(App._ioBusy === null, '[hammer] lock clean at end');

  return { name: 'import/scan multitask guardrails', total, failures };
};
