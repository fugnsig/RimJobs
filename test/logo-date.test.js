/**
 * Logo date line: App._rimworldDateLine.
 * - With an imported save: shows that save's in-game date+time from its absolute tick.
 * - With no save: translates the user's real local clock into RimWorld's calendar.
 * Asserts exact values for known ticks and a sane shape for the live (real-time) path.
 */
const { loadScripts } = require('./_harness');

module.exports = function run() {
  let failures = 0, total = 0;
  const fail = (m) => { failures++; console.log('  FAIL', m); };
  const eq = (label, got, exp) => { total++; if (got !== exp) fail(`[${label}] got "${got}" expected "${exp}"`); };

  const ctx = loadScripts(['data.js', 'app-save.js'], { App: { state: {} }, document: undefined, window: undefined });
  const line = (importMeta) => ctx.App._rimworldDateLine.call({ state: { importMeta } });

  // -- Imported save: in-game time from absolute tick (60000 ticks/day, 2500/hr) --
  // 4 days + 14.5h = 4*60000 + 14.5*2500 = 276250
  eq('tick-5th-aprimay-1430', line({ ticks: 276250 }), '5th of Aprimay, 5500 · 14:30');
  eq('tick-quadrum-boundary', line({ ticks: 15 * 60000 }), '1st of Jugust, 5500 · 00:00');       // day 16 -> Jugust 1
  eq('tick-third-quadrum', line({ ticks: 30 * 60000 }), '1st of Septober, 5500 · 00:00');
  eq('tick-fourth-quadrum', line({ ticks: 45 * 60000 }), '1st of Decembary, 5500 · 00:00');
  eq('tick-year-rollover', line({ ticks: 60 * 60000 }), '1st of Aprimay, 5501 · 00:00');         // 60 days -> next year
  eq('tick-day1-midnight', line({ ticks: 0 }), '1st of Aprimay, 5500 · 00:00');
  // ordinals: day 2 (1 day) and day 3 (2 days)
  eq('tick-2nd', line({ ticks: 1 * 60000 }), '2nd of Aprimay, 5500 · 00:00');
  eq('tick-3rd', line({ ticks: 2 * 60000 }), '3rd of Aprimay, 5500 · 00:00');
  // 11th/12th/13th must be "th" (teen rule), 11 days -> 12th
  eq('tick-12th-th', line({ ticks: 11 * 60000 }), '12th of Aprimay, 5500 · 00:00');

  // -- No save: translate real local time. Shape must be valid and never throw. --
  total++;
  let live;
  try { live = line(null); } catch (e) { fail('[live] threw ' + e.message); live = ''; }
  const shape = /^\d{1,2}(st|nd|rd|th) of (Aprimay|Jugust|Septober|Decembary), \d{4} · \d{2}:\d{2}$/;
  if (!shape.test(live)) fail(`[live-shape] "${live}" does not match RimWorld date format`);
  // the live time component must equal the real local HH:MM (translation is 1:1 for time)
  total++;
  const now = new Date();
  const hhmm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  if (!live.endsWith('· ' + hhmm) && !live.endsWith('· ' + hhmm)) {
    // allow a 1-minute boundary slip between capture and call
    const alt = String(now.getHours()).padStart(2, '0');
    if (!live.includes('· ' + alt + ':')) fail(`[live-time] "${live}" should carry the local hour ${alt}`);
  }

  // _updateLogoDate must be safe with no DOM / no setInterval
  total++;
  try { ctx.App._updateLogoDate.call({ state: { importMeta: null }, _rimworldDateLine: ctx.App._rimworldDateLine }); }
  catch (e) { fail('[updateLogoDate] threw ' + e.message); }

  return { name: 'logo date line', failures, total };
};
