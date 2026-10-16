/**
 * Relations-graph builder fuzz test.
 * Drives App._buildRelationGraph (derived data from imported pawn relations,
 * ghost relatives and manual relations) against corrupt/malformed state and
 * asserts it never throws and always yields finite node coordinates + sane edges.
 */
const { loadScripts } = require('./_harness');

module.exports = function run() {
  let failures = 0, total = 0;
  const fail = (m) => { failures++; console.log('  FAIL', m); };

  const ctx = loadScripts(['data.js', 'app-relations.js'], {
    App: { state: {} },
    document: { getElementById: () => null },
    window: { devicePixelRatio: 1 },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    document_unused: undefined,
  });

  const build = (label, state, opts = {}) => {
    total++;
    const app = Object.assign(Object.create(ctx.App), {
      state,
      _relNodes: opts.relNodes || [],
      _relEdges: [],
      _relHideUnknown: !!opts.hideUnknown,
    });
    try { app._buildRelationGraph(); }
    catch (e) { return fail(`[${label}] threw: ${e.message}`); }
    if (!Array.isArray(app._relNodes)) fail(`[${label}] _relNodes not array`);
    if (!Array.isArray(app._relEdges)) fail(`[${label}] _relEdges not array`);
    (app._relNodes || []).forEach((n, i) => {
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) fail(`[${label}] node${i} coord ${n.x},${n.y}`);
      if (n.id == null) fail(`[${label}] node${i} no id`);
    });
    (app._relEdges || []).forEach((e, i) => {
      if (e.from == null || e.to == null) fail(`[${label}] edge${i} missing endpoint`);
    });
    return app;
  };

  const pawn = (id, over = {}) => Object.assign({ id, name: id, loadID: id + 'L', relations: [], gender: 'Male' }, over);

  build('empty', { pawns: [] });
  build('two-valid', {
    pawns: [
      pawn('a', { relations: [{ def: 'Spouse', otherPawnRef: 'bL', startTicks: 10 }] }),
      pawn('b', { gender: 'Female', relations: [{ def: 'Spouse', otherPawnRef: 'aL' }] }),
    ],
  });
  build('relations-not-array', {
    pawns: [
      pawn('a', { relations: 'oops' }),
      pawn('b', { relations: { def: 'x' } }),
      pawn('c', { relations: 42 }),
      pawn('d', { relations: null }),
    ],
  });
  build('rel-entries-malformed', {
    pawns: [
      pawn('a', { relations: [null, {}, { def: 'Spouse' }, { otherPawnRef: 'bL' }, { def: null, otherPawnRef: null }] }),
      pawn('b'),
    ],
  });
  build('self-relation', {
    pawns: [pawn('a', { relations: [{ def: 'Spouse', otherPawnRef: 'aL' }] })],
  });
  build('dup-edges', {
    pawns: [
      pawn('a', { relations: [{ def: 'Spouse', otherPawnRef: 'bL' }, { def: 'Spouse', otherPawnRef: 'bL' }] }),
      pawn('b'),
    ],
  });
  build('ghosts-malformed', {
    pawns: [pawn('a', { relations: [{ def: 'Parent', otherPawnRef: 'ghostL' }] })],
    ghostPawns: [null, {}, { loadID: 'ghostL' }, { loadID: 'ghostL', resolved: false }],
  }, { hideUnknown: true });
  build('manualRelations-not-array', {
    pawns: [pawn('a'), pawn('b')],
    manualRelations: 'nope',
  });
  build('manualRelations-malformed', {
    pawns: [pawn('a'), pawn('b')],
    manualRelations: [null, {}, { from: 'a', to: 'b', def: 'Rival' }, { from: 'a' }],
  });
  build('pawn-no-id', { pawns: [{ name: 'x', relations: [] }, { id: undefined }] });
  const many = []; for (let i = 0; i < 80; i++) many.push(pawn('p' + i, { relations: [{ def: 'Friend', otherPawnRef: 'p' + ((i + 1) % 80) + 'L' }] }));
  build('stress-80', { pawns: many });
  build('reuse-existing-nodes', {
    pawns: [pawn('a'), pawn('b')],
  }, { relNodes: [{ id: 'a', x: 5, y: 6, pinned: true }] });

  return { name: 'relations graph fuzz', failures, total };
};
