/**
 * RimJobs logic test runner.
 *   node test/run-tests.js
 * Runs the pure-logic robustness tests (no Electron/DOM needed) and exits
 * non-zero if any assertion fails. The save-parser fuzz test skips cleanly when
 * no .rws is available (set RIMJOBS_SAVE to point at one).
 */
const tests = [
  './engine.optimiser.test.js',
  './scheduler-genes.test.js',
  './scheduler-couples.test.js',
  './planner-constraints.test.js',
  './hauling-priority.test.js',
  './priority-lock.test.js',
  './extended-priorities.test.js',
  './colour-accessibility.test.js',
  './dyslexia-accessibility.test.js',
  './css-quality.test.js',
  './strategic-focus.test.js',
  './persistence-storage.test.js',
  './save-stream.test.js',
  './window-visibility.test.js',
  './collapsed-logo-window.test.js',
  './logo-motion.test.js',
  './save-pawn-membership.test.js',
  './save-parser.fuzz.test.js',
  './save-export.fuzz.test.js',
  './save-export-path.test.js',
  './trait-editor.fuzz.test.js',
  './state-normaliser.fuzz.test.js',
  './clipboard-import.fuzz.test.js',
  './relations-graph.fuzz.test.js',
  './relations-tab.test.js',
  './blueprint-import.fuzz.test.js',
  './raid-calc.fuzz.test.js',
  './raid-tab.test.js',
  './records-tab.test.js',
  './charts-skill.fuzz.test.js',
  './skills-web.test.js',
  './armoury-calc.fuzz.test.js',
  './armoury-ui.test.js',
  './health-backstory.fuzz.test.js',
  './backstory-inheritance.test.js',
  './rimworld-1.7-compat.test.js',
  './blueprint-rework.fuzz.test.js',
  './blueprint-safety.test.js',
  './import-multitask.fuzz.test.js',
  './import-notice.test.js',
  './blueprint-xml.test.js',
  './stress-4d.fuzz.test.js',
  './logo-date.test.js',
  './pawn-name-order.test.js',
  './ideology-role-parser.test.js',
  './ideology-role-definitions.test.js',
  './ideology-planner.test.js',
  './journal.test.js',
  './manual-content.test.js',
  './tab-animation.test.js',
  './capability-corpus.test.js',
  './capability-evidence.test.js',
  './capacity-resolver.test.js',
  './c4-audit-contract.test.js',
  './requirement-scanner.test.js',
  './requirement-registry.test.js',
  './permission-resolver.test.js',
  './availability-resolver.test.js',
  './c4-compatibility.test.js',
  './c4-snapshot-cache.test.js',
  './c5-audit-contract.test.js',
  './effectiveness-scanner.test.js',
  './c5-pawn-stat-evidence.test.js',
  './effectiveness-registry.test.js',
  './structural-skill-passion.test.js',
  './structural-stat-resolver.test.js',
  './structural-learning-resolver.test.js',
  './structural-effectiveness-resolver.test.js',
  './c5-compatibility.test.js',
  './c6-rest-stat-registration.test.js',
  './c6-need-suppression-evidence.test.js',
  './c6-activity-provider-semantics.test.js',
  './c6-temporal-coverage.test.js',
  './c6-undergrounder-uv.test.js',
  './temporal-profile-resolver.test.js',
  './c6-static-gates.test.js',
  './c7-evaluation-coordinator.test.js',
  './c7-static-gates.test.js',
  './c7-grid-parity.test.js',
  './c7-consumer-parity.test.js',
  './c5-production-contract.test.js',
  './c7-skill-display-parity.test.js',
  './c7-ranking-parity.test.js',
  './c7-scheduler-parity.test.js',
  './c7-temporal-parity.test.js',
  './c7-package-resolution.test.js',
  './c7-render-sharing.test.js',
  './audit-hardening.test.js',
];

(async () => {
  let totalFail = 0, ran = 0, skipped = 0;
  for (const t of tests) {
    let r;
    try { r = require(t)(); if (r && typeof r.then === 'function') r = await r; }
    catch (e) { totalFail++; console.log(`\n[harness error] ${t}: ${e.stack || e.message}`); continue; }
    if (r.skipped) { skipped++; console.log(`\nSKIP  ${r.name} - ${r.reason || ''}`); continue; }
    ran++;
    const status = r.failures ? `${r.failures} FAILED` : 'all passed';
    console.log(`\n${r.failures ? 'FAIL' : 'PASS'}  ${r.name}: ${r.total} checks, ${status}`);
    totalFail += r.failures;
  }
  console.log(`\n=== ${ran} suite(s) run, ${skipped} skipped, ${totalFail} failure(s) ===`);
  process.exit(totalFail ? 1 : 0);
})();
