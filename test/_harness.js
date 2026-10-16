/**
 * Shared test harness.
 * Loads the renderer's plain <script> files (which define globals like `Engine`
 * and assign methods onto a global `App`) inside a Node `vm` sandbox, with
 * stubbed globals, so the pure logic can be exercised without Electron or a DOM.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const FILES_DIR = path.join(__dirname, '..', 'files');

/**
 * @param {string[]} relFiles  filenames under files/ to concatenate and run
 * @param {object}   ctxStubs  globals to expose to the scripts (App, JOBS, ...)
 * @returns the populated vm context (e.g. ctx.Engine, ctx.App)
 */
// Some module files are wired onto App via `_assignModule` (defined in app.js,
// which the harness does not load). Provide a faithful default so those files
// load. Mirrors app.js: copies descriptors, preserving getters/setters.
function _assignModule(target, source) {
  Object.getOwnPropertyNames(source).forEach(key => {
    const desc = Object.getOwnPropertyDescriptor(source, key);
    if (desc.get || desc.set) Object.defineProperty(target, key, desc);
    else Object.defineProperty(target, key, { ...desc, configurable: true, writable: true });
  });
  return target;
}

// Minimal stand-in for the app's global HTML-escaper (defined in app.js, which
// the harness doesn't load) so render-helper functions can be exercised.
function _escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Stand-in for the app's colour validator (defined in app.js).
function _safeColor(value, fallback = '#888888') {
  const c = String(value || '').trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(c)) return c;
  if (/^(rgb|rgba|hsl|hsla)\([\d\s.,%+-]+\)$/.test(c)) return c;
  if (/^var\(--[a-zA-Z0-9_-]+\)$/.test(c)) return c;
  return fallback;
}

function _pawnDisplayName(pawn, fallback = 'Pawn') {
  if (!pawn || typeof pawn !== 'object') return fallback;
  const clean = value => typeof value === 'string' ? value.trim() : '';
  const nickname = clean(pawn.nickname);
  const first = clean(pawn.firstName);
  const last = clean(pawn.lastName);
  if (nickname) return nickname;
  if (!last) return first || clean(pawn.name) || fallback;
  if (!first) return last;
  const hash = value => {
    let hash1 = 5381;
    let hash2 = 5381;
    for (let i = 0; i < value.length; i += 2) {
      hash1 = (Math.imul(hash1, 33) ^ value.charCodeAt(i)) | 0;
      if (i + 1 < value.length) {
        hash2 = (Math.imul(hash2, 33) ^ value.charCodeAt(i + 1)) | 0;
      }
    }
    return (hash1 + Math.imul(hash2, 1566083941)) | 0;
  };
  const firstHash = hash(first);
  const lastHash = hash(last);
  const combined = (firstHash ^ ((lastHash - 1640531527
    + (firstHash << 6) + (firstHash >> 2)) | 0)) | 0;
  return (combined & 1) === 1 ? first : last;
}

function _comparePawnGameOrder(a, b) {
  const value = raw => {
    const n = Number(raw);
    return Number.isFinite(n) && n !== -9999999 && n !== 999999 ? n : Infinity;
  };
  return value(a && a.gameOrder) - value(b && b.gameOrder)
    || value(a && a.displayOrder) - value(b && b.displayOrder);
}

const _PerfStub = {
  _enabled: false, _capturing: false, enabled: false,
  _activeOp: null, _longTasks: [],
  _contextMapStats: { requested: 0, created: 0, reused: 0 },
  enable() {}, disable() {}, startCapture() {}, stopCapture() { return null; },
  measure(_, fn) { return fn(); },
  async measureAsync(_, fn) { return fn(); },
  start() {}, end() {}, increment() {},
  _record() {}, _snapMemory() {}, buildReport() { return {}; },
  formatReport() { return ''; }
};

function loadScripts(relFiles, ctxStubs) {
  const ctx = Object.assign({ console, setTimeout, clearTimeout, Promise, _assignModule,
    _escapeHtml, _safeColor, _pawnDisplayName, _comparePawnGameOrder, Perf: _PerfStub }, ctxStubs);
  vm.createContext(ctx);
  const src = relFiles
    .map(f => fs.readFileSync(path.join(FILES_DIR, f), 'utf8').replace(/^﻿/, ''))
    .join('\n;\n');
  // `const Engine = {...}` / `const Charts = {...}` are lexical bindings and will
  // not attach to the context object on their own; copy them across if present.
  const capture = ['App', 'Engine', 'Charts', 'CapabilityEvidence', 'CapacityResolver', 'RequirementRegistry', 'EffectivenessDefinitionRegistry', 'C5RuntimeContract', 'C5DefinitionSnapshotFactory', 'StructuralEffectivenessContext', 'StructuralSkillResolver', 'StructuralPassionResolver', 'StructuralStatResolver', 'StructuralLearningResolver', 'StructuralEffectivenessResolver', 'TemporalProfileResolver', 'PermissionResolver', 'C4EvaluationContext', 'AvailabilityResolver', 'C4LegacyCompatibility', 'C5LegacyCompatibility', 'C7EvaluationCoordinator', 'Perf', 'PRESET_BUILDINGS',
    'JOBS', 'SKILLS', 'TRAITS', 'GENES', 'BACKSTORIES', 'VANILLA_DEF_SIZES', 'PriorityScale', 'WORK_FOCUS_GROUPS',
    '_capitalisePawnName', '_pawnDisplayName', '_comparePawnGameOrder']
    .map(name => `try { globalThis.${name} = ${name}; } catch (e) {}`).join(' ');
  vm.runInContext(src + '\n;' + capture, ctx);
  return ctx;
}

module.exports = { loadScripts, FILES_DIR };
