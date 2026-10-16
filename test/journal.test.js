/**
 * Journal rendering, editing, date and safety regressions.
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

  const elements = {};
  const element = id => (elements[id] ||= {
    id,
    innerHTML: '',
    value: '',
    style: {},
    dataset: {},
    classList: { contains: () => false },
    addEventListener() {},
    querySelectorAll: () => [],
    contains: () => true,
    setAttribute(name, value) { this[name] = value; },
    removeAttribute(name) { delete this[name]; },
    focus() { this.focused = true; },
  });
  const document = {
    getElementById: id => elements[id] || null,
    querySelector: () => null,
  };
  const state = {
    notes: [{ id: "bad');run()", title: '<Title>', body: '<Body>', color: 'purple', pinned: true, ts: 1 }],
    timeline: [{ id: "evt');run()", title: '<Event>', description: '<Details>', category: 'raid', year: 5501, quadrum: 2, day: 3, ts: 2 }],
    journalView: 'notes',
    timelineCategoryFilter: 'all',
    importMeta: { year: 5503, quadrum: 'Septober', day: 12 },
    raid: {},
  };
  const dismissed = [];
  const AppStub = {
    state,
    _checkCap: () => true,
    triggerAutoSave() {},
    toast() {},
    showConfirm: () => Promise.resolve(),
    showCustomModal: () => new Promise(() => {}),
    _dismissModal(value) { dismissed.push(value); },
  };
  const ctx = loadScripts(['data.js', 'app-tabs.js'], { App: AppStub, document, window: {} });
  const App = ctx.App;
  element('view-notes');

  App.renderJournal();
  const notesHtml = elements['view-notes'].innerHTML;
  check('untrusted note ID is escaped as data', notesHtml.includes('bad&#39;);run()')
    && !notesHtml.includes("App.toggleNotePin('bad"));
  check('pin control has visible content and an accessible name', notesHtml.includes('&#128204;')
    && notesHtml.includes('aria-label="Unpin note"'));
  check('colour controls have names, pressed state and visible selection', notesHtml.includes('Set note colour to Purple')
    && notesHtml.includes('aria-pressed="true"') && notesHtml.includes('&#10003;'));
  check('note content remains escaped', notesHtml.includes('&lt;Title&gt;') && notesHtml.includes('&lt;Body&gt;'));

  state.journalView = 'timeline';
  App.renderJournal();
  const timelineHtml = elements['view-notes'].innerHTML;
  check('untrusted event ID is escaped and never executable', timelineHtml.includes('evt&#39;);run()')
    && !timelineHtml.includes("App.deleteTimelineEvent('evt"));
  check('timeline supports editing', timelineHtml.includes('data-journal-action="event-edit"')
    && timelineHtml.includes('aria-label="Edit event"'));
  check('event content remains escaped', timelineHtml.includes('&lt;Event&gt;') && timelineHtml.includes('&lt;Details&gt;'));

  const currentDate = App._currentJournalDate();
  check('new events use the imported colony date', currentDate.year === 5503
    && currentDate.quadrum === 3 && currentDate.day === 12);

  const title = element('evt-title');
  const titleError = element('evt-title-error');
  element('evt-cat').value = 'raid';
  element('evt-year').value = '5504';
  element('evt-quad').value = '4';
  element('evt-day').value = '15';
  element('evt-desc').value = 'Survived';
  title.value = '   ';
  App.submitTimelineEvent();
  check('blank title keeps the modal open and shows validation', dismissed.length === 0
    && titleError.style.display === 'block' && title.focused === true);

  title.value = 'New event';
  App._timelineEditingId = null;
  App.submitTimelineEvent();
  const added = state.timeline[state.timeline.length - 1];
  check('valid event is added with bounded form values', dismissed.length === 1
    && added.title === 'New event' && added.year === 5504 && added.quadrum === 4 && added.day === 15);

  title.value = 'Edited event';
  element('evt-year').value = '1000000';
  element('evt-day').value = '-3';
  App._timelineEditingId = added.id;
  const countBeforeEdit = state.timeline.length;
  App.submitTimelineEvent();
  check('editing updates in place and bounds the date', state.timeline.length === countBeforeEdit
    && added.title === 'Edited event' && added.year === 99999 && added.day === 1);

  App.setJournalView('malformed');
  App.setTimelineCategoryFilter('malformed');
  check('invalid Journal view state falls back safely', state.journalView === 'notes'
    && state.timelineCategoryFilter === 'all');

  const css = fs.readFileSync(path.join(__dirname, '..', 'files', 'styles.css'), 'utf8');
  check('Journal controls use accessible target sizes', css.includes('width: 26px')
    && css.includes('min-width: 30px') && css.includes('.notes-grid'));

  return { name: 'Journal interactions and safety', failures, total };
};
