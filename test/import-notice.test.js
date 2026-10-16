/**
 * Conditional version/DLC import-notice test.
 * Verifies App._importNotice only fires when a save was imported AND that
 * expansion's data was absent, and that wording reflects older-version vs
 * DLC-inactive. Pure (reads this.state.importMeta).
 */
const { loadScripts } = require('./_harness');

module.exports = function run() {
  let failures = 0, total = 0;
  const fail = (m) => { failures++; console.log('  FAIL', m); };

  const ctx = loadScripts(['data.js', 'app-save.js'], {
    App: { state: {} },
    _safeColor: (c, f) => c || f || '#000',
    document: undefined, window: undefined,
  });
  const App = ctx.App;
  const notice = (feature, importMeta) => { App.state.importMeta = importMeta; return App._importNotice(feature); };

  const expectEmpty = (label, feature, im) => {
    total++;
    const out = notice(feature, im);
    if (out !== '') fail(`[${label}] expected empty, got: ${out.slice(0, 60)}`);
  };
  const expectContains = (label, feature, im, needle) => {
    total++;
    const out = notice(feature, im);
    if (typeof out !== 'string' || !out.includes('import-notice')) return fail(`[${label}] no notice rendered`);
    if (needle && !out.toLowerCase().includes(needle.toLowerCase())) fail(`[${label}] missing "${needle}" in: ${out}`);
  };

  // No import at all -> never show
  expectEmpty('no-import', 'ideology', null);
  expectEmpty('no-import-undef', 'biotech', undefined);

  // DLC data present -> relevant -> no notice
  expectEmpty('ideology-present', 'ideology', { gameVersion: '1.6.4633', versionNum: 1.6, ideology: true, biotech: true, royalty: true });
  expectEmpty('biotech-present', 'biotech', { gameVersion: '1.6.4633', versionNum: 1.6, biotech: true });
  expectEmpty('royalty-present', 'royalty', { gameVersion: '1.6.4633', versionNum: 1.6, royalty: true });

  // DLC absent on a current version -> "expansion was not active"
  expectContains('ideology-inactive', 'ideology', { gameVersion: '1.6.4633', versionNum: 1.6, ideology: false }, 'not active');
  expectContains('biotech-inactive', 'biotech', { gameVersion: '1.6.4633', versionNum: 1.6, biotech: false }, 'not active');

  // Older version that predates the expansion -> "predates"
  expectContains('ideology-old', 'ideology', { gameVersion: '1.2.2900', versionNum: 1.2, ideology: false }, 'predates');
  expectContains('biotech-old', 'biotech', { gameVersion: '1.3.3287', versionNum: 1.3, biotech: false }, 'predates');
  expectContains('royalty-old', 'royalty', { gameVersion: '1.0.2408', versionNum: 1.0, royalty: false }, 'predates');

  // Royalty present at 1.1 (intro) -> relevant
  expectEmpty('royalty-11', 'royalty', { gameVersion: '1.1.2654', versionNum: 1.1, royalty: true });

  // Unknown version string -> still renders a graceful notice, no crash
  expectContains('unknown-version', 'ideology', { gameVersion: 'Unknown', versionNum: null, ideology: false }, 'imported save');

  // Bad/garbage importMeta must not throw
  total++;
  try { App.state.importMeta = 'corrupt'; if (App._importNotice('ideology') !== '') fail('[corrupt-meta] expected empty'); }
  catch (e) { fail('[corrupt-meta] threw ' + e.message); }

  return { name: 'import notice (version/DLC)', failures, total };
};
