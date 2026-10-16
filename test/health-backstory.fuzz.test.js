/**
 * Robustness + regression tests for the recently-added, game-data-driven code:
 *   - data.js scanners: parseBackstoriesFromXML / parseTraitsFromXML /
 *     parseGenesFromXML / parseProstheticsFromXML  (renderer DOMParser code)
 *   - bodyPartMaxHP  (verified vanilla BodyPartDef hitPoints)
 *   - app-pawns: _personalizeBackstory, _prostheticEfficiency, _partStatus,
 *     _renderHealthSummary  (injury/health rendering maths)
 *
 * The regression cases lock in the field names verified against Core XML
 * (e.g. backstory <description>, trait degreeDatas, hediff addedPartProps) so
 * the assumptions we just corrected cannot silently regress. The fuzz cases feed
 * garbage and assert: never throw, no NaN/undefined leaks, sane output shapes.
 */
const { loadScripts } = require('./_harness');
const { DOMParser: XmlDOMParser } = require('@xmldom/xmldom');

// ── Minimal querySelector/querySelectorAll over @xmldom/xmldom (which only
//    implements getElementsByTagName). Supports the selector forms our parsers
//    use: "tag", "a > b", and "a, b" comma lists. ─────────────────────────────
function elementChildren(node) {
  const out = []; const cn = node.childNodes;
  if (cn) for (let i = 0; i < cn.length; i++) if (cn[i].nodeType === 1) out.push(cn[i]);
  return out;
}
function descendants(node, tag) {
  const out = []; const els = node.getElementsByTagName(tag);
  for (let i = 0; i < els.length; i++) out.push(els[i]);
  return out;
}
function selectAll(node, sel) {
  sel = String(sel).trim();
  if (sel.indexOf(',') >= 0) { let all = []; for (const p of sel.split(',')) all = all.concat(selectAll(node, p.trim())); return all; }
  if (sel.indexOf('>') >= 0) {
    const parts = sel.split('>').map(s => s.trim());
    let res = []; for (const ae of descendants(node, parts[0])) res = res.concat(elementChildren(ae).filter(c => c.tagName === parts[1]));
    return res;
  }
  return descendants(node, sel);
}
function patchChain(obj) {
  let proto = Object.getPrototypeOf(obj);
  while (proto) {
    if (!proto.__qsPatched && typeof proto.getElementsByTagName === 'function') {
      proto.__qsPatched = true;
      proto.querySelectorAll = function (sel) { return selectAll(this, sel); };
      proto.querySelector = function (sel) { const m = selectAll(this, sel); return m.length ? m[0] : null; };
      if (!Object.getOwnPropertyDescriptor(proto, 'children')) {
        Object.defineProperty(proto, 'children', { get() { return elementChildren(this); }, configurable: true });
      }
    }
    proto = Object.getPrototypeOf(proto);
  }
}
// Silence xmldom's console warnings/errors when the fuzzer feeds it junk XML.
const SILENT = { errorHandler: function () {}, locator: {} };
function DOMParserShim() {}
DOMParserShim.prototype.parseFromString = function (str, type) {
  const doc = new XmlDOMParser(SILENT).parseFromString(String(str || ''), type || 'text/xml');
  patchChain(doc);
  if (doc.documentElement) patchChain(doc.documentElement);
  return doc;
};

module.exports = function run() {
  let failures = 0, total = 0;
  const fail = (m) => { failures++; console.log('  FAIL', m); };
  const ok = (cond, m) => { total++; if (!cond) fail(m); };

  const ctx = loadScripts(['data.js', 'app-pawns.js'], {
    DOMParser: DOMParserShim,
    document: { getElementById: () => null, createElement: () => ({ style: {}, appendChild() {} }) },
    window: { getSelection: () => '' },
    App: {
      state: {
        prostheticEfficiency: {}, backstoryStories: {}, backstoryStoriesByTitle: {},
        pawns: [], customGenes: {}, customBackstories: {}, customTraits: {}, precepts: {}
      },
      getXeno: () => ({ skillMods: {}, genes: [] }),
      getTrait: () => null, getRole: () => ({}), getIdeoEffects: () => ({}),
    },
  });
  const App = ctx.App;

  // ============ REGRESSION: verified field names / structures ============
  // -- Backstory: <description> (NOT <baseDesc>), legacy id, lowercase title --
  const bsXml = `<Defs><BackstoryDef>
      <defName>Hermit82</defName><title>hermit</title><titleShort>hermit</titleShort>
      <description>Worn out, [PAWN_nameDef] left [PAWN_possessive] city.</description>
      <slot>Adulthood</slot>
      <workDisables><li>Social</li></workDisables>
      <skillGains><Plants>4</Plants><Crafting>3</Crafting></skillGains>
    </BackstoryDef></Defs>`;
  const bs = ctx.parseBackstoriesFromXML(bsXml);
  ok(bs.Hermit82, '[bs] keyed by defName');
  if (bs.Hermit82) {
    ok(bs.Hermit82.slot === 'adult', '[bs] slot Adulthood->adult, got ' + bs.Hermit82.slot);
    ok(bs.Hermit82.title === 'Hermit', '[bs] title capitalised, got ' + bs.Hermit82.title);
    ok(/\[PAWN_nameDef\]/.test(bs.Hermit82.desc), '[bs] raw description tokens kept');
    ok(bs.Hermit82.skills.plant === 4 && bs.Hermit82.skills.craft === 3, '[bs] skillGains parsed, got ' + JSON.stringify(bs.Hermit82.skills));
    ok(bs.Hermit82.incapable.indexOf('social') >= 0, '[bs] workDisables->incapable');
  }
  // Empty when only <baseDesc> would have been wrong: ensure <description> wins
  ok(Object.keys(ctx.parseBackstoriesFromXML('<Defs><BackstoryDef><defName>X9</defName><slot>Childhood</slot><description>hi</description></BackstoryDef></Defs>')).length === 1, '[bs] minimal def parses');

  // -- Trait: degreeDatas > li with label + degree --
  const trXml = `<Defs><TraitDef><defName>Industriousness</defName><degreeDatas>
      <li><label>industrious</label><degree>2</degree></li>
      <li><label>lazy</label><degree>-1</degree></li>
    </degreeDatas></TraitDef></Defs>`;
  const tr = ctx.parseTraitsFromXML(trXml);
  ok(Object.keys(tr).length === 2, '[trait] two degrees, got ' + Object.keys(tr).length);
  ok(Object.values(tr).some(t => t.label === 'Industrious'), '[trait] degree label capitalised');
  ok(Object.values(tr).some(t => t.label === 'Lazy'), '[trait] negative-degree label');

  // -- Gene: name + category only, NO fabricated skill mods --
  const gnXml = `<Defs><GeneDef><defName>Hemogenic</defName><label>hemogenic</label>
      <displayCategory>Hemogen</displayCategory><description>x</description>
      <aptitudes><li><skill>Shooting</skill><level>4</level></li></aptitudes></GeneDef></Defs>`;
  const gn = ctx.parseGenesFromXML(gnXml);
  ok(gn.mod_gene_hemogenic, '[gene] keyed mod_gene_<def>');
  if (gn.mod_gene_hemogenic) {
    ok(gn.mod_gene_hemogenic.label === 'Hemogenic', '[gene] label capitalised');
    ok(gn.mod_gene_hemogenic.category === 'Hemogen', '[gene] category from displayCategory');
    ok(Object.keys(gn.mod_gene_hemogenic.skillMods).length === 0, '[gene] no fabricated skillMods');
  }

  // -- Prosthetic: HediffDef addedPartProps > partEfficiency --
  const hdXml = `<Defs><HediffDef><defName>BionicArm</defName><label>bionic arm</label>
      <addedPartProps><partEfficiency>1.25</partEfficiency></addedPartProps></HediffDef>
      <HediffDef><defName>NotAPart</defName><label>flu</label></HediffDef></Defs>`;
  const pr = ctx.parseProstheticsFromXML(hdXml);
  ok(pr.BionicArm && pr.BionicArm.efficiency === 1.25, '[prosthetic] partEfficiency 1.25, got ' + JSON.stringify(pr.BionicArm));
  ok(!pr.NotAPart, '[prosthetic] hediff without addedPartProps skipped');

  // ============ REGRESSION: bodyPartMaxHP (verified hitPoints) ============
  const hp = ctx.bodyPartMaxHP;
  const hpCases = [['torso', 40], ['head', 25], ['brain', 10], ['eye', 10], ['nose', 10],
    ['jaw', 20], ['clavicle', 25], ['sternum', 20], ['pelvis', 25], ['lung', 15],
    ['kidney', 15], ['liver', 20], ['foot', 25], ['left arm', 30], ['right hand', 20],
    ['left index finger', 8], ['right big toe', 8], ['heart', 15]];
  for (const [name, exp] of hpCases) ok(hp(name) === exp, `[hp] ${name} expected ${exp}, got ${hp(name)}`);
  ok(hp('zzz unknown part') === 0, '[hp] unknown part -> 0');
  ok(hp(null) === 0 && hp('') === 0, '[hp] null/empty -> 0');

  // ============ FUZZ: parsers never throw, return plain objects ============
  const rnd = (() => { let s = 1234567; return () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff; })();
  const junk = ['', '<Defs>', '<Defs></Defs>', '<x', null, undefined, '<BackstoryDef>', 12345,
    '<Defs><BackstoryDef><defName></defName></BackstoryDef></Defs>',
    '<Defs><TraitDef Abstract="True"><defName>B</defName></TraitDef></Defs>',
    '<Defs><HediffDef><addedPartProps><partEfficiency>abc</partEfficiency></addedPartProps></HediffDef></Defs>',
    '<Defs><GeneDef><defName>G&amp;</defName><label></label></GeneDef></Defs>'];
  for (let i = 0; i < 200; i++) {
    let x = junk[i % junk.length];
    if (i > junk.length) x = '<Defs><BackstoryDef><defName>F' + i + '</defName><slot>' +
      (rnd() > 0.5 ? 'Childhood' : 'zzz') + '</slot><description>' + (rnd() > 0.5 ? '[PAWN_x]' : '') + '</description></BackstoryDef></Defs>';
    for (const fn of ['parseBackstoriesFromXML', 'parseTraitsFromXML', 'parseGenesFromXML', 'parseProstheticsFromXML']) {
      total++;
      try { const r = ctx[fn](x); if (!r || typeof r !== 'object' || Array.isArray(r)) fail(`[fuzz:${fn}] bad return for ${JSON.stringify(x)}`); }
      catch (e) { fail(`[fuzz:${fn}] threw on ${JSON.stringify(x)}: ${e.message}`); }
    }
  }

  // ============ FUZZ: _personalizeBackstory ============
  const genders = ['male', 'female', 'enby', '', null, undefined, 123];
  const raws = ['[PAWN_nameDef] was [PAWN_possessive] hero. [PAWN_pronoun] ran.',
    '[PAWN_objective] and [PAWN_reflexive]', 'no tokens here', '[PAWN_unknown] [weird]',
    '', null, undefined, '[PAWN_nameDef]'.repeat(50)];
  for (let i = 0; i < 300; i++) {
    const raw = raws[i % raws.length];
    const pawn = (i % 5 === 0) ? null : { nickname: (i % 7 ? 'Maria' : ''), name: 'X', gender: genders[i % genders.length] };
    total++;
    let out;
    try { out = App._personalizeBackstory(raw, pawn); }
    catch (e) { fail(`[personalise] threw: ${e.message}`); continue; }
    if (typeof out !== 'string') fail('[personalise] not a string');
    else if (/\[PAWN_/.test(out)) fail('[personalise] left a PAWN token: ' + out.slice(0, 40));
  }
  // Specific: male pronoun + name substitution
  const male = App._personalizeBackstory('[PAWN_nameDef] lost [PAWN_possessive] arm. [PAWN_pronoun] coped.', { name: 'Bob', gender: 'male' });
  ok(/Bob lost his arm\. He coped\./.test(male), '[personalise] male: "' + male + '"');

  // ============ FUZZ: _prostheticEfficiency / _partStatus / _renderHealthSummary ============
  App.state.prostheticEfficiency = { BionicArm: { label: 'Bionic arm', efficiency: 1.25 }, BadEff: { efficiency: NaN } };
  ok(App._prostheticEfficiency('BionicArm') === 1.25, '[prosth] scanned value used');
  ok(App._prostheticEfficiency('Unknown') === null, '[prosth] unknown -> null (no fabrication)');
  ok(App._prostheticEfficiency('BadEff') === null, '[prosth] NaN efficiency -> null');

  const hediffPool = [
    { def: 'Stab', part: 'left arm', partIdx: 25, type: 'injury', severity: 12, permanent: false },
    { def: 'Scar', part: 'torso', partIdx: 0, type: 'injury', severity: 3, permanent: true },
    { def: 'BionicArm', part: 'right arm', partIdx: 36, type: 'replaced', severity: 0 },
    { def: 'MissingBodyPart', part: 'left hand', partIdx: 28, type: 'missing', severity: 0 },
    { def: 'Flu', part: '', partIdx: -1, type: 'condition', severity: 0.4 },
    { def: 'X', part: 'zzz', partIdx: 999, type: 'injury', severity: -5, permanent: false },
    { def: null, part: null, partIdx: NaN, type: 'injury', severity: 'oops' },
  ];
  for (let i = 0; i < 300; i++) {
    const n = Math.floor(rnd() * 5);
    const health = []; for (let k = 0; k < n; k++) health.push(hediffPool[Math.floor(rnd() * hediffPool.length)]);
    const pawn = { health, nickname: 'P' };
    // _partStatus on a random part index
    total++;
    try {
      const st = App._partStatus(pawn, Math.floor(rnd() * 70) - 2, 'left arm');
      if (st.efficiency != null && !Number.isFinite(st.efficiency)) fail('[partStatus] non-finite efficiency');
      if (!Number.isFinite(st.hp) || st.hp < 0) fail('[partStatus] bad hp ' + st.hp);
    } catch (e) { fail('[partStatus] threw: ' + e.message); }
    // _renderHealthSummary must produce a string with no NaN/undefined
    total++;
    try {
      const htmlOut = App._renderHealthSummary(pawn);
      if (typeof htmlOut !== 'string') fail('[healthSummary] not a string');
      else if (/NaN|undefined/.test(htmlOut)) fail('[healthSummary] leaked NaN/undefined: ' + htmlOut.slice(0, 80));
    } catch (e) { fail('[healthSummary] threw: ' + e.message); }
  }

  return { name: 'health + backstory/scan robustness', total, failures };
};
