const fs = require('fs');
const path = require('path');

module.exports = function run() {
  let failures = 0, total = 0;
  const source = fs.readFileSync(path.join(__dirname, '..', 'files', 'app-tabs.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'files', 'rimjobs.html'), 'utf8');
  const check = (label, condition) => {
    total++;
    if (!condition) {
      failures++;
      console.log('  FAIL', label);
    }
  };

  check('quick start present', source.includes('>Quick Start</strong>'));
  check('priority lock documented', source.includes('<strong>Lock:</strong>'));
  check('dynamic priority range documented', source.includes('Auto-Assign and Work Planner suggestions use the whole selected range')
    && source.includes('<strong>Range 1-X</strong> pill'));
  check('strategic Colony Focus documented with constraints', source.includes('<strong>Colony Focus:</strong>')
    && source.includes('sole coverage for an unrelated important job always win')
    && source.includes('<strong>Focused Recommendations:</strong>'));
  check('current Work Planner label used', source.includes('>Work Planner</strong>')
    && !source.includes('click the brain icon'));
  check('game-order sort documented', source.includes('Game Order</strong>'));
  check('RimWorld generated short names documented', source.includes('deterministic first-or-last fallback'));
  check('re-import choices documented', source.includes('<strong>Import Again:</strong>'));
  check('refresh preservation documented', source.includes('missing pawns trigger a remove-or-keep prompt'));
  check('save role refresh and manual override documented', source.includes('refreshes game-sourced ideology roles')
    && source.includes('roles explicitly changed in RimJobs'));
  check('definition-driven role safety documented', source.includes('uses only explicit, complete work restrictions')
    && source.includes('conflicting definition remains permissive'));
  check('role scan scope documented', source.includes('exact ideology <em>role definitions</em>')
    && source.includes("save's active mods and current game-version folder"));
  check('ideology collapse controls documented', source.includes('collapse or expand the Memes, Precepts and Rituals sections'));
  check('Journal colours and editing are documented', source.includes('Green, Red, Blue, Purple')
    && source.includes('Record and edit events')
    && source.includes('use the imported colony date'));
  check('health is not called read-only', !source.includes('<strong>Health:</strong> Read-only'));
  check('crash report path documented', source.includes('%APPDATA%\\RimJobs\\crash-report.ndjson'));
  check('crash report privacy documented', source.includes('Save XML, clipboard contents'));
  check('low-memory scan behaviour documented', source.includes('available memory is below 4 GiB'));
  check('dyslexia font faces and independent combinations documented', source.includes('regular, bold, italic, and bold-italic text throughout the app')
    && source.includes('works independently with every theme and palette combination'));
  check('window transparency lock documented', source.includes('<strong>Lock window transparency</strong>')
    && source.includes('disable accidental slider changes across launches'));
  check('formula limits are qualified', source.includes('Planning Formulas &amp; Limits'));
  check('outdated rws button wording removed', !source.includes('the .rws button in the sidebar'));
  const tabBlock = (html.match(/<div class="main-tabs">([\s\S]*?)<div id="savePill"/) || [])[1] || '';
  const tabOrder = [...tabBlock.matchAll(/id="tab-([^"]+)"/g)].map(m => m[1]);
  check('main tab source order is recognised', JSON.stringify(tabOrder) === JSON.stringify([
    'work', 'sched', 'armoury', 'blue', 'notes', 'dash', 'ideo', 'relations',
    'records', 'raid', 'settings', 'help', 'legal'
  ]));

  const orderBlock = (source.match(/const ORDER = \[([\s\S]*?)\];/) || [])[1] || '';
  const manualOrder = [...orderBlock.matchAll(/'([^']+)'/g)].map(m => m[1]);
  check('quick start is first in contents order', manualOrder[0] === 'Quick Start');
  check('manual follows sidebar then tab order', JSON.stringify(manualOrder) === JSON.stringify([
    'Quick Start', 'Pawn Cards', 'Save File Import', 'Edit and Export', 'Share and Import',
    'Xenotype', 'Custom Traits', 'Priorities', 'Work Planner', 'Shift Planner', 'Armoury', 'Apparel Protection',
    'Blueprints', 'Journal', 'Skills Web', 'Ideology', 'Relations', 'Records', 'Raids',
    'Settings', 'Mod Awareness', 'Overlay Controls',
    'Troubleshooting', 'Planning Formulas'
  ]));
  const headings = [...source.matchAll(/<div><strong style="color:var\(--text\)">(.*?)<\/strong>/g)]
    .map(m => m[1].replace(/&amp;/g, '&'));
  check('every manual section is represented in the order map', headings.length === manualOrder.length
    && headings.every(title => manualOrder.some(prefix => title.indexOf(prefix) === 0))
    && manualOrder.every(prefix => headings.filter(title => title.indexOf(prefix) === 0).length === 1));
  check('priority sub-feature stays with priorities tab', manualOrder.indexOf('Work Planner') === manualOrder.indexOf('Priorities') + 1);
  check('Armoury reference stays with Armoury tab', manualOrder.indexOf('Apparel Protection') === manualOrder.indexOf('Armoury') + 1);
  check('Armoury threat presets describe working controls', source.includes('Direct Comparison simulates effective DPS')
    && source.includes('Custom sharp and blunt armour values'));
  check('Armoury manual uses one utility slot and regional protection', source.includes('one Belt')
    && source.includes('selected body region') && !source.includes('two Belts'));
  check('sidebar editors stay with sidebar guidance', manualOrder.indexOf('Xenotype') === manualOrder.indexOf('Share and Import') + 1
    && manualOrder.indexOf('Custom Traits') === manualOrder.indexOf('Xenotype') + 1);
  check('Settings feature stays with Settings tab', manualOrder.indexOf('Mod Awareness') === manualOrder.indexOf('Settings') + 1);
  check('Shift Planner manual accurately reflects UV and Undergrounder rules',
    source.includes('Undergrounder adjusts mood preferences, not UV sensitivity')
    && !source.includes('sleeps through daylight unless Undergrounder'));
  check('Raids manual does not claim predicted next-raid date window and notes Randy clamping',
    !source.includes('Shows the earliest and latest dates the next raid can arrive')
    && source.includes('clamped to 35 - 10,000'));
  check('Offline privacy and Records tab visibility are documented in Settings',
    source.includes('blocks external network requests')
    && source.includes('including Records'));

  return { name: 'in-app manual content', failures, total };
};
