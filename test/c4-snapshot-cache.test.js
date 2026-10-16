const { loadScripts } = require('./_harness');

module.exports = function run() {
  let total = 0;
  let failures = 0;
  const check = (label, condition) => {
    total++;
    if (!condition) {
      failures++;
      console.log('  FAIL', label);
    }
  };

  const counters = new Map();
  const Perf = {
    _contextMapStats: { requested: 0, created: 0, reused: 0 },
    increment(name, amount = 1) {
      counters.set(name, (counters.get(name) || 0) + amount);
    },
    measure(name, fn) { return fn(); },
    start() {},
    end() {},
  };
  let builds = 0;
  const RequirementRegistry = {
    createSnapshot(options) {
      builds++;
      return { build: builds, options };
    },
  };
  const jobsA = [{ id: 'firefight' }];
  const jobsB = [{ id: 'custom-job' }];
  const App = {
    allJobs: jobsA,
    state: {
      pawns: [],
      scannedWorkTypeDefs: { A: {} },
      scannedWorkGiverDefs: { B: {} },
      scannedCapacityDefs: { C: {} },
      scannedRaceWorkPolicies: { Human: {} },
      activePackageResolution: { ids: ['ludeon.rimworld'], completeness: 'complete' },
      requirementUncertainty: {},
      effectivenessProvider: null,
    },
  };

  loadScripts(['app-render.js'], {
    App,
    Perf,
    RequirementRegistry,
    C5DefinitionSnapshotFactory: { createSnapshot() { return null; } },
  });

  const first = App._c4DefinitionSnapshot();
  const second = App._c4DefinitionSnapshot();
  check('C4-CACHE-001 first access builds one snapshot', builds === 1);
  check('C4-CACHE-002 steady-state access returns the cached identity', second === first);
  check('C4-CACHE-003 first access records one miss', counters.get('c4.snapshot.cacheMiss') === 1);
  check('C4-CACHE-004 second access records one hit', counters.get('c4.snapshot.cacheHit') === 1);

  App.allJobs = jobsB;
  App._c4InvalidateSnapshot();
  const third = App._c4DefinitionSnapshot();
  check('C4-CACHE-005 invalidation records its counter', counters.get('c4.snapshot.invalidations') === 1);
  check('C4-CACHE-006 invalidated access rebuilds once', builds === 2);
  check('C4-CACHE-007 invalidated access returns a new snapshot', third !== first);
  check('C4-CACHE-008 rebuilt snapshot reads current definition state', third.options.jobCatalog === jobsB);
  check('C4-CACHE-009 rebuild records a second miss', counters.get('c4.snapshot.cacheMiss') === 2);

  const fourth = App._c4DefinitionSnapshot();
  check('C4-CACHE-010 rebuilt snapshot becomes the new steady-state cache', fourth === third);
  check('C4-CACHE-011 post-rebuild access records a second hit', counters.get('c4.snapshot.cacheHit') === 2);

  return { name: 'C4 snapshot cache lifecycle', total, failures };
};
