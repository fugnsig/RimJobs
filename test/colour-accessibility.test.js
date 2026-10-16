/**
 * App-wide colour-blind mode: persisted toggle, accessible semantic tokens,
 * and non-colour cues for priority, schedule, and relationship displays.
 */
const fs = require('fs');
const path = require('path');
const { loadScripts } = require('./_harness');

module.exports = function run() {
  let failures = 0, total = 0;
  const check = (label, condition) => {
    total++;
    if (!condition) { failures++; console.log('  FAIL', label); }
  };

  const root = path.join(__dirname, '..');
  const css = fs.readFileSync(path.join(root, 'files', 'styles.css'), 'utf8');
  const appSource = fs.readFileSync(path.join(root, 'files', 'app.js'), 'utf8');
  const tabs = fs.readFileSync(path.join(root, 'files', 'app-tabs.js'), 'utf8');
  const save = fs.readFileSync(path.join(root, 'files', 'app-save.js'), 'utf8');
  const relations = fs.readFileSync(path.join(root, 'files', 'app-relations.js'), 'utf8');

  check('setting defaults off', appSource.includes('colourBlindMode: false'));
  check('theme applies app-wide class', appSource.includes("classList.toggle('colour-blind-mode', colourBlindMode)"));
  check('toggle persists through autosave', appSource.includes('setColourBlindMode(enabled)')
    && appSource.includes('this.triggerAutoSave()'));
  check('loaded value is strict boolean', save.includes('colourBlindMode = this.state.settings.colourBlindMode === true'));
  check('Settings exposes labelled toggle', tabs.includes('Colour-blind friendly palette')
    && tabs.includes('App.setColourBlindMode(this.checked)'));

  check('dark accessible tokens exist', css.includes('body.colour-blind-mode')
    && css.includes('--accent:      #56b4e9')
    && css.includes('--p4-txt: #f19a6a'));
  check('light accessible tokens exist', css.includes('body.light-theme.colour-blind-mode')
    && css.includes('--accent:      #005a9c')
    && css.includes('--p4-txt: #8c2e00'));
  check('priority scale has blue-orange override', css.includes('--priority-cb-rgb')
    && css.includes('body.colour-blind-mode .prio-box.priority-scaled'));
  check('Journal palette changes with colour-blind mode', css.includes('--note-green-bg: rgba(0,158,115,0.15)')
    && css.includes('--timeline-death: #d55e00')
    && css.includes('body.light-theme.colour-blind-mode'));
  check('Journal colour controls expose a non-colour selected cue', tabs.includes('class="journal-colour-btn"')
    && tabs.includes('aria-pressed="${n.color === c.id}"')
    && tabs.includes("n.color === c.id ? '&#10003;' : ''"));

  const luminance = hex => {
    const values = hex.match(/[0-9a-f]{2}/gi).map(value => parseInt(value, 16) / 255)
      .map(value => value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4));
    return (0.2126 * values[0]) + (0.7152 * values[1]) + (0.0722 * values[2]);
  };
  const contrast = (a, b) => {
    const first = luminance(a), second = luminance(b);
    return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
  };
  const contrastPairs = [
    ['56b4e9', '1e2026'], ['80c7ed', '1e2026'], ['f0c65a', '1e2026'], ['f19a6a', '1e2026'],
    ['005a9c', 'e5f3fa'], ['004b78', 'e4eff6'], ['765000', 'fff2cc'], ['8c2e00', 'fde9dd'],
  ];
  check('semantic text tokens meet WCAG AA contrast', contrastPairs.every(pair => contrast(pair[0], pair[1]) >= 4.5));

  const ctx = loadScripts(['data.js', 'app-priorities.js', 'app-schedule.js'], {
    App: { state: {} },
    window: { innerWidth: 1200 },
    document: { getElementById: () => null, querySelectorAll: () => [] },
  });
  const app = Object.assign(Object.create(ctx.App), {
    state: {
      settings: { manualPriorities: true, manualPriorityMax: 9, colourBlindMode: true },
      shiftTypes: ['Anything', 'Work'], shiftColors: ['#111111', '#222222'],
      pawns: [{ id: 'p1' }], priorities: { p1: { mining: 1 } },
    },
  });
  check('priority P1 starts at accessible blue', app._priorityColourStyle(1).includes('--priority-cb-rgb:0,114,178'));
  check('priority PX ends at accessible orange', app._priorityColourStyle(9).includes('--priority-cb-rgb:230,159,0'));
  check('schedule palette is replaced without mutating stored colour', app._schedDisplayColour(1) === '#e69f00'
    && app.state.shiftColors[1] === '#222222');
  check('schedule cells gain numeric marker', app._schedMarker(1) === '2');
  app.state.settings.colourBlindMode = false;
  check('schedule marker disappears in default mode', app._schedMarker(1) === '');

  check('relation categories have accessible colours', relations.includes('REL_ACCESSIBLE_COLOURS')
    && relations.includes("blood:   '#0072b2'")
    && relations.includes("other:   '#e69f00'"));
  check('relation categories have line patterns', relations.includes('REL_CATEGORY_PATTERNS')
    && relations.includes('ctx.setLineDash(this.REL_CATEGORY_PATTERNS'));
  check('manual documents non-colour cues', tabs.includes('schedule markers, relation line patterns, icons, and text preserve meaning without colour alone'));

  return { name: 'colour accessibility mode', failures, total };
};
