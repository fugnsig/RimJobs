/**
 * Clipboard-import fuzz test.
 * Drives App.parsePawnText (the pasted-pawn untrusted-input surface) against
 * JSON, RimWorld-XML, wiki/plain-text and garbage inputs, asserting it always
 * returns a valid pawn object or null - never throws.
 *
 * DOMParser is browser-only, so we supply a small regex-based stand-in with the
 * same querySelector/querySelectorAll contract (it never throws). This exercises
 * parsePawnText's own logic; the real browser DOMParser is assumed hardened.
 */
const { loadScripts } = require('./_harness');

function FakeDOMParser() {}
FakeDOMParser.prototype.parseFromString = function (str) {
  const lastTag = (sel) => String(sel).trim().split(/\s+/).pop();
  const firstBlock = (s, tag) => {
    const m = s.match(new RegExp('<' + tag + '>([\\s\\S]*?)<\\/' + tag + '>'));
    return m ? m[1] : null;
  };
  const nodeFrom = (block) => ({
    textContent: block,
    querySelector: (sel) => { const b = firstBlock(block, lastTag(sel)); return b == null ? null : { textContent: b }; },
  });
  return {
    querySelector: (sel) => { const b = firstBlock(str, lastTag(sel)); return b == null ? null : nodeFrom(b); },
    querySelectorAll: (sel) => {
      const tag = lastTag(sel);
      const re = new RegExp('<' + tag + '>([\\s\\S]*?)<\\/' + tag + '>', 'g');
      const out = []; let m;
      while ((m = re.exec(str))) out.push(nodeFrom(m[1]));
      return out;
    },
  };
};

module.exports = function run() {
  let failures = 0, total = 0;
  const fail = (m) => { failures++; console.log('  FAIL', m); };

  const ctx = loadScripts(['data.js', 'app-pawns.js'], {
    App: { state: { pawns: [], priorities: {} } },
    DOMParser: FakeDOMParser,
    document: undefined, window: undefined,
  });
  const App = ctx.App;
  const parse = (t) => App.parsePawnText(t);

  const expectGraceful = (label, text) => {
    total++;
    let res;
    try { res = parse(text); }
    catch (e) { return fail(`[${label}] threw: ${e.message}`); }
    if (res === null) return; // valid "couldn't parse"
    if (typeof res !== 'object') return fail(`[${label}] returned ${typeof res}`);
    if (typeof res.name !== 'string') fail(`[${label}] name ${typeof res.name}`);
    if (!res.skills || typeof res.skills !== 'object') fail(`[${label}] skills bad`);
    else for (const k in res.skills) if (!Number.isFinite(res.skills[k])) fail(`[${label}] skill ${k}=${res.skills[k]}`);
    return res;
  };

  // garbage / empties
  expectGraceful('empty', '');
  expectGraceful('whitespace', '   \n\t  ');
  expectGraceful('garbage', 'lkjasdf!@#$%^&*()');
  expectGraceful('emoji-spam', '🔥🔥🔥👾🤖'.repeat(200));
  expectGraceful('huge', 'Shooting: 5\n'.repeat(20000));
  expectGraceful('numbers-only', '99999999999999999999\n-1\n3.14159');

  // JSON branch
  expectGraceful('json-valid-rimjobs', JSON.stringify({ _rimjobsPawn: true, pawn: { name: 'Bob', skills: { shoot: 4 }, passions: {} }, priorities: { x: { mining: 1 } } }));
  expectGraceful('json-rimjobs-empty-pawn', JSON.stringify({ _rimjobsPawn: true, pawn: {} }));
  expectGraceful('json-not-rimjobs', JSON.stringify([1, 2, 3]));
  expectGraceful('json-scalars', '42');
  expectGraceful('json-null', 'null');
  expectGraceful('json-broken', '{ "_rimjobsPawn": true, "pawn": { ');
  expectGraceful('json-deep', '['.repeat(500) + ']'.repeat(500));

  // XML branch
  expectGraceful('xml-full', '<name><nick>Cara</nick></name><skills><li><def>Shooting</def><level>8</level><passion>Major</passion></li><li><def>Mining</def><level>3</level><passion>Minor</passion></li></skills><story><childhood>Urchin</childhood><adulthood>Soldier</adulthood></story>');
  expectGraceful('xml-empty-skills', '<name></name><skills></skills>');
  expectGraceful('xml-nan-level', '<skills><li><def>Mining</def><level>abc</level></li></skills>');
  expectGraceful('xml-unknown-skill', '<skills><li><def>SomeMod.QuantumTinkering</def><level>5</level></li></skills>');
  expectGraceful('xml-unclosed', '<name><nick>Bob</nick><skills><li><def>Melee');
  expectGraceful('xml-name-only', '<name><first>Solo</first><last>Pawn</last></name>');

  // plain-text / wiki
  expectGraceful('wiki-passions', 'Shooting: 12 🔥🔥\nMelee 8 🔥\nMining 4\nCooking: 0');
  expectGraceful('wiki-named', 'Name: Test Pawn\nConstruction: 7\nSocial: 9 minor');
  expectGraceful('wiki-colons-everywhere', ':::::: 5 :: 9 :::');

  // _defLabelOrHumanize feeds nearly every UI label - must coerce any input to a
  // string and never throw (a corrupt def can be a number/object/array).
  [undefined, null, '', 'Gun_Autopistol', 'MyMod.SomeThing_3', 42, 3.14, {}, [], { def: 'x' }, true, NaN].forEach((v, i) => {
    total++;
    try {
      const out = App._defLabelOrHumanize(v);
      if (typeof out !== 'string') fail(`[defLabel#${i}] returned ${typeof out}`);
    } catch (e) { fail(`[defLabel#${i}] threw on ${String(v)}: ${e.message}`); }
  });

  return { name: 'clipboard import fuzz', failures, total };
};
