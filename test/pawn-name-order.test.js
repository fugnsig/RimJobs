const fs = require('fs');
const path = require('path');
const { loadScripts } = require('./_harness');

module.exports = function run() {
  let failures = 0, total = 0;
  const fail = message => { failures++; console.log('  FAIL', message); };
  const eq = (label, got, expected) => {
    total++;
    if (got !== expected) fail(`[${label}] got "${got}" expected "${expected}"`);
  };

  const ctx = loadScripts(['data.js'], {});
  const display = ctx._pawnDisplayName;

  eq('nickname wins', display({ nickname: 'Crow', firstName: 'Curalbo', lastName: 'Corecer', name: 'Crow' }), 'Crow');
  eq('nickname words auto-capitalised', display({ nickname: 'crow junior' }), 'Crow Junior');
  eq('hyphen and apostrophe auto-capitalised', display({ nickname: "anne-marie o'connor" }), "Anne-Marie O'Connor");
  eq('intentional internal capitals preserved', display({ nickname: 'mcDonald' }), 'McDonald');
  eq('Unicode name auto-capitalised', display({ nickname: 'élodie østergård' }), 'Élodie Østergård');
  eq('typed trailing space preserved', ctx._capitalisePawnName('john '), 'John ');
  eq('generated last-name label', display({ nickname: '', firstName: 'White', lastName: 'Dorna', name: 'White Dorna' }), 'Dorna');
  eq('generated first-name label one', display({ nickname: '', firstName: 'Trado', lastName: 'Nasen', name: 'Trado Nasen' }), 'Trado');
  eq('generated first-name label two', display({ nickname: '', firstName: 'Carob', lastName: 'Alder', name: 'Carob Alder' }), 'Carob');
  eq('generated Unicode last-name label', display({ nickname: '', firstName: 'Galga', lastName: 'Roiñoñocan', name: 'Galga Roiñoñocan' }), 'Roiñoñocan');
  eq('real save uses Unity Mono short name', display({ nickname: '', firstName: 'Lotocer', lastName: 'barracuda', name: 'Lotocer barracuda' }), 'Lotocer');
  eq('name single fallback', display({ nickname: '', lastName: '', name: 'fluffy' }), 'Fluffy');
  eq('hand-made pawn fallback', display({ name: 'Pawn 2' }), 'Pawn 2');
  eq('blank values ignored', display({ nickname: '  ', firstName: ' Carob ', lastName: 'Alder', name: 'Carob Alder' }), 'Carob');

  const activeNameInput = { value: 'john doe' };
  const pawn = { id: 'p1', nickname: '' };
  let saveTriggered = false;
  const renameCtx = loadScripts(['data.js', 'app-priorities.js'], {
    App: {
      state: { pawns: [pawn] },
      triggerAutoSave() { saveTriggered = true; },
    },
    document: {
      activeElement: activeNameInput,
      querySelector() { return null; },
      querySelectorAll() { return []; },
    },
  });
  renameCtx.App.renameNickname('p1', activeNameInput.value);
  eq('edited nickname stored capitalised', pawn.nickname, 'John Doe');
  eq('active nickname input capitalised', activeNameInput.value, 'John Doe');
  eq('capitalised nickname saved', saveTriggered, true);

  const activeFirstNameInput = {
    value: 'mary jane', selectionStart: 9, selectionEnd: 9,
    setSelectionRange(start, end) { this.selection = [start, end]; },
  };
  const firstNamePawn = { id: 'p2' };
  const fieldCtx = loadScripts(['data.js', 'app-pawns.js'], {
    App: {
      state: { pawns: [firstNamePawn] },
      triggerAutoSave() {},
    },
    document: { activeElement: activeFirstNameInput },
  });
  fieldCtx.App.setPawnField('p2', 'firstName', activeFirstNameInput.value);
  eq('edited first name stored capitalised', firstNamePawn.firstName, 'Mary Jane');
  eq('active first name input capitalised', activeFirstNameInput.value, 'Mary Jane');

  const ordered = [
    { id: 'unset', displayOrder: -9999999, thingIDNumber: 1 },
    { id: 'third', displayOrder: 3, thingIDNumber: 50 },
    { id: 'first', displayOrder: -3, thingIDNumber: 90 },
    { id: 'second', displayOrder: -1, thingIDNumber: 20 },
  ].sort(ctx._comparePawnGameOrder).map(p => p.id).join(',');
  eq('display order with unset last', ordered, 'first,second,third,unset');

  const tied = [
    { id: 'source-first', displayOrder: 0, thingIDNumber: 900 },
    { id: 'source-second', displayOrder: 0, thingIDNumber: 100 },
  ].sort(ctx._comparePawnGameOrder).map(p => p.id).join(',');
  eq('equal display order preserves source order', tied, 'source-first,source-second');

  const resolved = [
    { id: 'b', gameOrder: 1, displayOrder: -10 },
    { id: 'a', gameOrder: 0, displayOrder: 10 },
  ].sort(ctx._comparePawnGameOrder).map(p => p.id).join(',');
  eq('resolved parser order wins', resolved, 'a,b');

  const saveSource = fs.readFileSync(path.join(__dirname, '..', 'files', 'app-save.js'), 'utf8');
  total++;
  if (!/playerSettingsBlocks\[hasNestedPawn \? playerSettingsBlocks\.length - 1 : 0\]/.test(saveSource)) {
    fail('[nested carrier order] parser does not select the carrier playerSettings block');
  }
  total++;
  if (!/playerSettingsBlocks\.length === 0[\s\S]*\? -9999999[\s\S]*Number\.isFinite\(parsedDisplayOrder\) \? parsedDisplayOrder : 0/.test(saveSource)) {
    fail('[missing display order] existing playerSettings does not use RimWorld Scribe default 0');
  }
  total++;
  if (!/match\.displayOrder = incoming\.displayOrder/.test(saveSource)
      || !/match\.gameOrder = incoming\.gameOrder/.test(saveSource)) {
    fail('[refresh order fields] refresh does not replace cached game-order fields');
  }

  return { name: 'pawn display name and game order', failures, total };
};
