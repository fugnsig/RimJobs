/**
 * PERFORMANCE DIAGNOSTICS
 * Lightweight instrumentation for stress testing. Disabled by default.
 */

const Perf = {
  _enabled: false,
  _capturing: false,
  _samples: null,      // Map<string, number[]> of durations in ms
  _counters: null,     // Map<string, number>
  _startTime: 0,
  _memSnapshots: [],
  _longTaskThreshold: 50,
  _activeOp: null,
  _longTasks: [],
  _contextMapStats: { requested: 0, created: 0, reused: 0 },

  get enabled() { return this._enabled; },

  enable() {
    this._enabled = true;
    this._reset();
  },

  disable() {
    this._enabled = false;
    this._capturing = false;
    this._samples = null;
    this._counters = null;
    this._marks = null;
    this._memSnapshots = [];
    this._longTasks = [];
    this._activeOp = null;
    this._contextMapStats = { requested: 0, created: 0, reused: 0 };
  },

  _reset() {
    this._samples = new Map();
    this._counters = new Map();
    this._marks = new Map();
    this._memSnapshots = [];
    this._startTime = 0;
    this._capturing = false;
    this._contextMapStats = { requested: 0, created: 0, reused: 0 };
    this._activeOp = null;
    this._longTasks = [];
  },

  startCapture() {
    if (!this._enabled) this.enable();
    this._reset();
    this._capturing = true;
    this._startTime = performance.now();
    this._snapMemory();
  },

  stopCapture() {
    if (!this._capturing) return null;
    this._capturing = false;
    this._snapMemory();
    return this.buildReport();
  },

  measure(name, fn) {
    if (!this._enabled) return fn();
    const t0 = performance.now();
    try {
      return fn();
    } finally {
      const dt = performance.now() - t0;
      this._record(name, dt);
    }
  },

  async measureAsync(name, fn) {
    if (!this._enabled) return fn();
    const t0 = performance.now();
    try {
      return await fn();
    } finally {
      const dt = performance.now() - t0;
      this._record(name, dt);
    }
  },

  start(name) {
    if (!this._enabled) return;
    if (!this._marks) this._marks = new Map();
    this._marks.set(name, performance.now());
  },

  end(name) {
    if (!this._enabled || !this._marks) return;
    const t0 = this._marks.get(name);
    if (t0 === undefined) return;
    this._marks.delete(name);
    this._record(name, performance.now() - t0);
  },

  increment(name, n) {
    if (!this._enabled) return;
    if (!this._counters) this._counters = new Map();
    this._counters.set(name, (this._counters.get(name) || 0) + (n || 1));
  },

  _record(name, dt) {
    if (!this._samples) this._samples = new Map();
    let arr = this._samples.get(name);
    if (!arr) { arr = []; this._samples.set(name, arr); }
    if (arr.length >= 5000) arr.splice(0, arr.length - 4999);
    arr.push(dt);
    if (this._capturing && dt >= this._longTaskThreshold) {
      this.increment('ui.longTask', 1);
      if (this._longTasks.length >= 1000) this._longTasks.shift();
      this._longTasks.push({
        t: Math.round(performance.now() - this._startTime),
        duration: Math.round(dt * 10) / 10,
        probe: name,
        operation: this._activeOp
      });
    }
  },

  _snapMemory() {
    if (!this._capturing) return;
    try {
      if (performance.memory) {
        this._memSnapshots.push({
          t: performance.now() - this._startTime,
          used: performance.memory.usedJSHeapSize,
          total: performance.memory.totalJSHeapSize
        });
      }
    } catch (_) {}
  },

  _percentile(sorted, p) {
    if (sorted.length === 0) return 0;
    const idx = Math.ceil((p / 100) * sorted.length) - 1;
    return sorted[Math.max(0, idx)];
  },

  _stats(arr) {
    if (!arr || arr.length === 0) return null;
    const sorted = [...arr].sort((a, b) => a - b);
    const sum = sorted.reduce((s, v) => s + v, 0);
    return {
      count: sorted.length,
      total: Math.round(sum * 100) / 100,
      mean: Math.round((sum / sorted.length) * 100) / 100,
      min: Math.round(sorted[0] * 100) / 100,
      max: Math.round(sorted[sorted.length - 1] * 100) / 100,
      p50: Math.round(this._percentile(sorted, 50) * 100) / 100,
      p95: Math.round(this._percentile(sorted, 95) * 100) / 100,
      p99: Math.round(this._percentile(sorted, 99) * 100) / 100
    };
  },

  buildReport() {
    const duration = this._startTime
      ? Math.round(performance.now() - this._startTime)
      : 0;

    const probes = {};
    if (this._samples) {
      for (const [name, arr] of this._samples) {
        probes[name] = this._stats(arr);
      }
    }

    const counters = {};
    if (this._counters) {
      for (const [name, val] of this._counters) {
        counters[name] = val;
      }
    }

    const scenario = {};
    try {
      if (typeof App !== 'undefined') {
        scenario.pawnCount = (App.state.pawns || []).length;
        scenario.jobCount = (typeof JOBS !== 'undefined' ? JOBS.length : 0)
          + (App.state.customJobs || []).length;
        scenario.modCount = Object.keys(App.state.defSources || {}).length;
        scenario.activeTab = App.state.activeTab;
        scenario.layout = App._isPortrait ? (App._isPortrait() ? 'vertical' : 'horizontal') : 'unknown';
      }
    } catch (_) {}

    const memory = {
      snapshots: this._memSnapshots.map(s => ({
        t: Math.round(s.t),
        usedMB: Math.round(s.used / 1048576 * 10) / 10,
        totalMB: Math.round(s.total / 1048576 * 10) / 10
      }))
    };
    try {
      if (performance.memory) {
        memory.currentUsedMB = Math.round(performance.memory.usedJSHeapSize / 1048576 * 10) / 10;
        memory.currentTotalMB = Math.round(performance.memory.totalJSHeapSize / 1048576 * 10) / 10;
      }
    } catch (_) {}

    return {
      version: 1,
      timestamp: new Date().toISOString(),
      durationMs: duration,
      scenario,
      probes,
      counters,
      contextMaps: { ...this._contextMapStats },
      longTasks: this._longTasks.slice(),
      memory
    };
  },

  formatReport(report) {
    if (!report) return 'No capture data.';
    const lines = [];
    lines.push('Performance Capture Report');
    lines.push('='.repeat(40));
    lines.push('');
    lines.push(`Duration: ${(report.durationMs / 1000).toFixed(1)}s`);
    if (report.scenario) {
      const s = report.scenario;
      lines.push(`Pawns: ${s.pawnCount || 0}  Jobs: ${s.jobCount || 0}  Mods: ${s.modCount || 0}`);
      lines.push(`Tab: ${s.activeTab || '-'}  Layout: ${s.layout || '-'}`);
    }
    lines.push('');

    const probeNames = Object.keys(report.probes || {}).sort();
    if (probeNames.length > 0) {
      lines.push('Probes (ms)');
      lines.push('-'.repeat(40));
      const pad = (s, w) => String(s).padStart(w);
      lines.push(`${'Name'.padEnd(30)} ${'cnt'.padStart(5)} ${'total'.padStart(8)} ${'mean'.padStart(7)} ${'p50'.padStart(7)} ${'p95'.padStart(7)} ${'max'.padStart(7)}`);
      for (const name of probeNames) {
        const s = report.probes[name];
        lines.push(`${name.padEnd(30)} ${pad(s.count,5)} ${pad(s.total,8)} ${pad(s.mean,7)} ${pad(s.p50,7)} ${pad(s.p95,7)} ${pad(s.max,7)}`);
      }
      lines.push('');
    }

    const counterNames = Object.keys(report.counters || {}).sort();
    if (counterNames.length > 0) {
      lines.push('Counters');
      lines.push('-'.repeat(40));
      for (const name of counterNames) {
        lines.push(`  ${name}: ${report.counters[name]}`);
      }
      lines.push('');
    }

    if (report.contextMaps) {
      const cm = report.contextMaps;
      lines.push('Context Maps');
      lines.push('-'.repeat(40));
      lines.push(`  Requested: ${cm.requested}  Created: ${cm.created}  Reused: ${cm.reused}`);
      lines.push('');
    }

    if (report.memory) {
      lines.push('Memory');
      lines.push('-'.repeat(40));
      if (report.memory.currentUsedMB != null) {
        lines.push(`  Current: ${report.memory.currentUsedMB} MB used / ${report.memory.currentTotalMB} MB total`);
      }
      if (report.memory.snapshots && report.memory.snapshots.length >= 2) {
        const first = report.memory.snapshots[0];
        const last = report.memory.snapshots[report.memory.snapshots.length - 1];
        const delta = Math.round((last.usedMB - first.usedMB) * 10) / 10;
        lines.push(`  Start: ${first.usedMB} MB  End: ${last.usedMB} MB  Delta: ${delta > 0 ? '+' : ''}${delta} MB`);
      }
    }

    return lines.join('\n');
  }
};
