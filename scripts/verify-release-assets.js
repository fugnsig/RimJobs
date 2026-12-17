/**
 * Release asset guard. Runs automatically before `npm run build` (npm `prebuild`
 * hook) and fails the build when the packaged app would be missing a local file.
 *
 * It collects every local asset the app loads:
 *   - <script src>, <link href> and <img src> in files/*.html
 *   - url(...) in files/styles.css
 *   - path.join(__dirname, ...) and require('./...') targets in main.js / preload.js
 * and checks that each one
 *   1. exists on disk,
 *   2. is tracked by git (an untracked file is absent from a clean CI checkout),
 *   3. is included by electron-builder's `build.files` patterns.
 * Runtime outputs (crash report, state files) are not assets and are not listed.
 * It also fails if shipped code or the build config contains a debug or test launch
 * setting (DevTools port, inspector, alternative profile, DevTools window).
 *
 * With --packaged (npm `postbuild`) it reads the built dist/win-unpacked app.asar and
 * checks that every asset, runtime dependency and the koffi native binary shipped,
 * that no test/script/doc files leaked in, and that packaged code has no debug settings.
 *
 * Usage: node scripts/verify-release-assets.js [--packaged]   (exit 0 = OK, 1 = problem)
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const rel = p => path.relative(ROOT, p).split(path.sep).join('/');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const isLocal = ref => ref && !/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(ref);

function collectAssets() {
  const assets = new Map(); // relative path -> where it is referenced
  const add = (file, from) => { if (!assets.has(file)) assets.set(file, from); };

  for (const html of fs.readdirSync(path.join(ROOT, 'files')).filter(n => n.endsWith('.html'))) {
    const text = read('files/' + html).replace(/<!--[\s\S]*?-->/g, '');
    for (const m of text.matchAll(/<(?:script|link|img)\b[^>]*?\b(?:src|href)\s*=\s*"([^"]+)"/gi)) {
      if (isLocal(m[1])) add('files/' + m[1].split(/[?#]/)[0], 'files/' + html);
    }
  }
  const css = read('files/styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) {
    if (isLocal(m[1])) add('files/' + m[1].split(/[?#]/)[0], 'files/styles.css');
  }
  for (const entry of ['main.js', 'preload.js', 'preload-logo.js']) {
    const text = read(entry);
    for (const m of text.matchAll(/path\.join\(__dirname((?:\s*,\s*'[^']+')+)\s*\)/g)) {
      const parts = [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]);
      const target = parts.join('/');
      if (/\.(?:js|html|css|ico|png|otf|json)$/i.test(target) && !/crash-report/.test(target)) add(target, entry);
    }
    for (const m of text.matchAll(/require\(\s*'\.\/([^']+)'\s*\)/g)) {
      add(/\.\w+$/.test(m[1]) ? m[1] : m[1] + '.js', entry);
    }
  }
  return assets;
}

function gitTracked(files) {
  try {
    execFileSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: ROOT, stdio: 'ignore' });
  } catch (_) {
    return null; // not a git checkout (e.g. a source archive): skip the tracking check
  }
  const out = execFileSync('git', ['ls-files', '--', ...files], { cwd: ROOT, encoding: 'utf8' });
  return new Set(out.split(/\r?\n/).filter(Boolean));
}

function packagedByBuilder(file, patterns) {
  if (file === 'package.json' || patterns.includes(file)) return true; // builder always ships package.json
  const top = file.split('/')[0];
  const base = path.posix.basename(file);
  return top === 'files' && patterns.includes('files/**/*') && !base.startsWith('.');
}

// Debug and test-only launch settings must never ship. RimJobs' own code and
// build config never add DevTools ports, inspectors, alternative profiles or
// DevTools windows; those are only ever passed by hand on a test command line.
const DEBUG_PATTERNS = /remote-debugging|--inspect|inspect-brk|user-data-dir|openDevTools|ELECTRON_RUN_AS_NODE|NODE_OPTIONS|appendSwitch\(/;
function shippedSources() {
  const out = ['main.js', 'preload.js', 'preload-logo.js', 'keyboard-hook.js', 'logo-motion.js'];
  for (const name of fs.readdirSync(path.join(ROOT, 'files'))) {
    if (/\.(?:js|html)$/.test(name)) out.push('files/' + name);
  }
  return out;
}
function debugSwitchProblems(sources, pkg) {
  const problems = [];
  for (const [file, text] of sources) {
    const lines = text.split(/\r?\n/);
    lines.forEach((line, i) => {
      if (DEBUG_PATTERNS.test(line)) problems.push(`${file}:${i + 1} enables a debug/test launch setting: ${line.trim().slice(0, 120)}`);
    });
  }
  const build = JSON.stringify(pkg.build || {});
  if (DEBUG_PATTERNS.test(build)) problems.push('package.json build config contains a debug/test launch setting');
  return problems;
}

// Minimal asar reader (header only, no dependency): [uint32 4][uint32 headerSize]
// then a pickle holding [uint32 payload][uint32 jsonLength][json].
function readAsar(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const head = Buffer.alloc(16);
    fs.readSync(fd, head, 0, 16, 0);
    const headerSize = head.readUInt32LE(4);
    const jsonLength = head.readUInt32LE(12);
    const json = Buffer.alloc(jsonLength);
    fs.readSync(fd, json, 0, jsonLength, 16);
    const header = JSON.parse(json.toString('utf8'));
    const entries = new Map();
    (function walk(node, prefix) {
      for (const [name, child] of Object.entries(node.files || {})) {
        const p = prefix ? prefix + '/' + name : name;
        if (child.files) walk(child, p); else entries.set(p, child);
      }
    })(header, '');
    const readEntry = name => {
      const entry = entries.get(name);
      if (!entry || entry.unpacked) return null;
      const buf = Buffer.alloc(entry.size);
      fs.readSync(fd, buf, 0, entry.size, 8 + headerSize + Number(entry.offset));
      return buf.toString('utf8');
    };
    return { entries, contents: [...entries.keys()].filter(n => /\.(?:js|html)$/.test(n) && !n.startsWith('node_modules/'))
      .map(n => [n, readEntry(n)]).filter(e => e[1] != null) };
  } finally { fs.closeSync(fd); }
}

function checkPackaged(pkg) {
  const resources = path.join(ROOT, 'dist', 'win-unpacked', 'resources');
  const asarFile = path.join(resources, 'app.asar');
  if (!fs.existsSync(asarFile)) return [`packaged app not found at ${rel(asarFile)} (run the build first)`];
  const { entries, contents } = readAsar(asarFile);
  const problems = [];
  for (const file of [...collectAssets().keys(), 'main.js', 'preload.js', 'package.json']) {
    if (!entries.has(file)) problems.push(`packaged app.asar is missing ${file}`);
  }
  for (const dep of Object.keys(pkg.dependencies || {})) {
    if (![...entries.keys()].some(n => n.startsWith('node_modules/' + dep + '/'))) problems.push(`packaged app.asar is missing runtime dependency ${dep}`);
  }
  const unpacked = path.join(resources, 'app.asar.unpacked', 'node_modules');
  const nativeFound = (function find(dir) {
    if (!fs.existsSync(dir)) return false;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory() ? find(p) : /koffi\.node$/.test(e.name)) return true;
    }
    return false;
  })(unpacked);
  if (!nativeFound) problems.push('koffi native binary (koffi.node) is not in app.asar.unpacked');
  const leaked = [...entries.keys()].filter(n => /^(?:test|scripts|docs|tools|backups)\//.test(n) || /@xmldom/.test(n));
  if (leaked.length) problems.push(`packaged app contains development files: ${leaked.slice(0, 5).join(', ')}`);
  problems.push(...debugSwitchProblems(contents.map(([n, t]) => ['app.asar/' + n, t]), {}));
  problems.push(...fuseProblems(path.join(ROOT, 'dist', 'win-unpacked', (pkg.build && pkg.build.executableName || pkg.name) + '.exe')));
  return problems;
}

// Electron fuse wire (V1): sentinel, version byte, length byte, then one byte per
// fuse ('0' disabled, '1' enabled). Order: RunAsNode, EnableCookieEncryption,
// EnableNodeOptionsEnvironmentVariable, EnableNodeCliInspectArguments, ...
// The app runs elevated, so the Node debugging entry points must be disabled:
// otherwise NODE_OPTIONS=--inspect in the user's environment would open an
// inspector on an administrator process.
function fuseProblems(exe) {
  if (!fs.existsSync(exe)) return [`packaged executable not found at ${rel(exe)}`];
  const buf = fs.readFileSync(exe);
  const at = buf.indexOf(Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX'));
  if (at < 0 || buf[at + 32] !== 1) return ['Electron fuse wire (V1) not found in the packaged executable'];
  const wire = buf.slice(at + 34, at + 34 + buf[at + 33]).toString('latin1');
  const required = { 0: 'RunAsNode', 2: 'EnableNodeOptionsEnvironmentVariable', 3: 'EnableNodeCliInspectArguments' };
  return Object.entries(required).filter(([index]) => wire[index] !== '0')
    .map(([, name]) => `Electron fuse ${name} is not disabled in the packaged executable (wire ${wire})`);
}

function main() {
  const pkg = JSON.parse(read('package.json'));
  if (process.argv.includes('--packaged')) {
    const problems = checkPackaged(pkg);
    if (problems.length) {
      console.error('Packaged app check FAILED:\n  - ' + problems.join('\n  - '));
      process.exit(1);
    }
    console.log('Packaged app check passed: all assets, runtime dependencies and the koffi native binary are packaged; Node debugging fuses disabled; '
      + 'no development files or debug launch settings.');
    return;
  }
  const patterns = (pkg.build && pkg.build.files) || [];
  const assets = collectAssets();
  const files = [...assets.keys()].sort();
  const tracked = gitTracked(files);
  const problems = [];
  for (const file of files) {
    const from = assets.get(file);
    if (!fs.existsSync(path.join(ROOT, file))) problems.push(`${file} (referenced by ${from}) does not exist`);
    else if (tracked && !tracked.has(file)) problems.push(`${file} (referenced by ${from}) is not tracked by git, so a clean checkout would lack it`);
    if (!packagedByBuilder(file, patterns)) problems.push(`${file} (referenced by ${from}) is not included by package.json build.files`);
  }
  for (const dep of Object.keys(pkg.dependencies || {})) {
    if (!patterns.some(p => p.startsWith('node_modules/' + dep + '/'))) {
      problems.push(`runtime dependency ${dep} is not included by package.json build.files`);
    }
  }
  problems.push(...debugSwitchProblems(shippedSources().map(f => [f, read(f)]), pkg));
  if (problems.length) {
    console.error('Release asset check FAILED:\n  - ' + problems.join('\n  - '));
    process.exit(1);
  }
  console.log(`Release asset check passed: ${files.length} local assets present, `
    + (tracked ? 'tracked by git, ' : 'git check skipped (not a git checkout), ')
    + 'and packaged; no debug launch settings in shipped code.');
}

if (require.main === module) main();
module.exports = { collectAssets, debugSwitchProblems, readAsar };
