/**
 * Configurable priority range, automatic tier scaling, and colour progression.
 * Four semantic automatic tiers spread proportionally across the selected 1-X range.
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
  const eq = (label, got, expected) => check(
    `${label}: got ${JSON.stringify(got)}, expected ${JSON.stringify(expected)}`,
    got === expected
  );

  const ctx = loadScripts(['data.js', 'app-priorities.js'], {
    App: { state: {} },
    window: { innerWidth: 1200 },
    document: { getElementById: () => null, querySelectorAll: () => [] },
  });
  const PriorityScale = ctx.PriorityScale;
  let renders = 0, saves = 0;
  const app = Object.assign(Object.create(ctx.App), {
    state: {
      settings: {
        manualPriorities: true, manualPriorityMax: 9, priorityLocked: false,
        clickDirection: 'left-to-high', disableScrollWheel: false, invertWheel: false,
      },
      pawns: [{ id: 'p1' }],
      priorities: { p1: { mining: null } },
    },
    renderTable() { renders++; },
    triggerAutoSave() { saves++; },
  });

  eq('configured maximum syncs to scale', app._manualPriorityMax(), 9);
  eq('manual scale accepts P9', PriorityScale.lowestManual(), 9);
  check('automatic range follows configured maximum', PriorityScale.isAuto(4)
    && PriorityScale.isAuto(5) && PriorityScale.isAuto(9));
  check('P9 is a valid priority value', PriorityScale.isValid(9));
  check('automatic tiers scale across 1-9', [1, 2, 3, 4]
    .map(tier => PriorityScale.autoPriority(tier)).join(',') === '1,4,6,9');

  const p1 = app._prioCellHTML('p1', 'mining', 1);
  const p5 = app._prioCellHTML('p1', 'mining', 5);
  const p9 = app._prioCellHTML('p1', 'mining', 9);
  check('numeric cells use scaled colour class', /priority-scaled p1/.test(p1) && /priority-scaled p9/.test(p9));
  check('P1 is green hue', /--priority-hue:120/.test(p1));
  check('middle priority receives intermediate hue', /--priority-hue:60/.test(p5));
  check('configured lowest priority is red hue', /--priority-hue:0/.test(p9));

  const click = button => ({ button, preventDefault() {} });
  app.handlePriorityClick(click(0), 'p1', 'mining');
  eq('left click starts at configured lowest', app.state.priorities.p1.mining, 9);
  app.handlePriorityClick(click(0), 'p1', 'mining');
  eq('left click raises towards P1', app.state.priorities.p1.mining, 8);
  app.state.priorities.p1.mining = null;
  app.handlePriorityClick(click(2), 'p1', 'mining');
  eq('right click starts at P1', app.state.priorities.p1.mining, 1);
  app.handlePriorityClick(click(2), 'p1', 'mining');
  eq('right click lowers away from P1', app.state.priorities.p1.mining, 2);

  app.state.settings.clickDirection = 'left-to-low';
  app.state.priorities.p1.mining = null;
  app.handlePriorityClick(click(0), 'p1', 'mining');
  eq('reversed left click starts at P1', app.state.priorities.p1.mining, 1);
  app.state.settings.clickDirection = 'left-to-high';

  app.handlePriorityKey({ key: '9' }, 'p1', 'mining');
  eq('keyboard accepts configured P9', app.state.priorities.p1.mining, 9);
  app.handlePriorityKey({ key: '0' }, 'p1', 'mining');
  eq('keyboard zero clears priority', app.state.priorities.p1.mining, null);

  app.state.settings.manualPriorities = false;
  app.handlePriorityKey({ key: '9' }, 'p1', 'mining');
  eq('simple mode keeps its fixed enabled value', app.state.priorities.p1.mining, 3);
  app.state.settings.manualPriorities = true;

  app.state.priorities.p1.mining = 9;
  app.setManualPriorityMax(4);
  eq('range reduction preserves stored P9', app.state.priorities.p1.mining, 9);
  eq('range reduction updates interaction ceiling', PriorityScale.lowestManual(), 4);
  check('range change renders and saves', renders > 0 && saves > 0);

  eq('manual maximum clamps below P4', PriorityScale.setManualMax(1), 4);
  eq('manual maximum clamps above P9', PriorityScale.setManualMax(20), 9);
  PriorityScale.setManualMax(4);

  const styles = fs.readFileSync(path.join(__dirname, '..', 'files', 'styles.css'), 'utf8');
  check('dark theme uses dynamic priority hue', styles.includes('.prio-box.priority-scaled'));
  check('light theme uses dynamic priority hue', styles.includes('body.light-theme .prio-box.priority-scaled'));
  const tabs = fs.readFileSync(path.join(__dirname, '..', 'files', 'app-tabs.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'files', 'rimjobs.html'), 'utf8');
  check('Priorities toolbar exposes range pill', html.includes('class="priority-range-pill"')
    && html.includes('id="priorityRangeSelect"')
    && html.includes('App.setManualPriorityMax(this.value)'));
  check('Settings no longer exposes range selector', !tabs.includes('Numbered priority range'));
  check('manual documents dynamic automatic scaling', tabs.includes('Auto-Assign and Work Planner suggestions use the whole selected range')
    && tabs.includes('Range 1-X'));

  return { name: 'dynamic priority range', failures, total };
};
