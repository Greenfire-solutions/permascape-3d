// Drawing lines and shapes: snapping onto what is drawn, angle lock, tidying freehand strokes,
// and moving, adding and removing corners of lines, loops and zones.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../src/lib/drawing.ts';

const fence = (id, points) => ({ id, kind: 'fence', name: id, points });
const near = (a, b, eps = 1e-9) => Math.abs(a[0] - b[0]) < eps && Math.abs(a[1] - b[1]) < eps;

test('a new line starts exactly on the end of the last fence, or tees into its side', () => {
  const f = fence('a', [[0, 0], [20, 0], [20, 10]]);
  const end = D.snapPoint([20.6, 10.4], [f], 1);
  assert.equal(end.kind, 'corner');
  assert.deepEqual(end.point, [20, 10]);
  const side = D.snapPoint([8, 0.7], [f], 1);
  assert.equal(side.kind, 'edge');
  assert.ok(near(side.point, [8, 0]));
  const free = D.snapPoint([8, 5], [f], 1);
  assert.equal(free.kind, 'none');
  assert.deepEqual(free.point, [8, 5]);
});

test('corners win over sides, and the line being drawn snaps to its own first corner', () => {
  const f = fence('a', [[0, 0], [10, 0]]);
  // 0.5 m from the corner and 0.3 m from the side: the corner wins
  assert.deepEqual(D.snapPoint([10.4, 0.3], [f], 1).point, [10, 0]);
  const own = D.snapPoint([30.2, 29.8], [], 1, { extra: [[30, 30], [40, 30]] });
  assert.deepEqual(own.point, [30, 30]);
});

test('earthworks, keylines and sectors are not snap targets', () => {
  const swale = { id: 's', kind: 'swale', name: 's', points: [[0, 0], [10, 0]] };
  assert.equal(D.snapPoint([10.2, 0], [swale], 1).kind, 'none');
});

test('a dragged corner does not snap to itself or the sides that move with it', () => {
  const f = fence('a', [[0, 0], [10, 0], [10, 10]]);
  // dragging corner 1 near its old place stays where the pointer is
  assert.deepEqual(D.snapPoint([10.3, 0.2], [f], 1, { skip: { id: 'a', node: 1 } }).point, [10.3, 0.2]);
  // but it still snaps to the fence's other corners
  assert.deepEqual(D.snapPoint([0.3, 0.2], [f], 1, { skip: { id: 'a', node: 1 } }).point, [0, 0]);
});

test('shift locks the angle in 15 degree steps and keeps the length', () => {
  const p = D.lockAngle([0, 0], [10, 1]);
  assert.ok(near(p, [Math.hypot(10, 1), 0], 1e-9));
  const q = D.lockAngle([0, 0], [7, 7.4]);
  assert.ok(Math.abs(Math.atan2(q[1], q[0]) - Math.PI / 4) < 1e-9);
  assert.ok(Math.abs(Math.hypot(...q) - Math.hypot(7, 7.4)) < 1e-9);
});

test('a jittery hand-drawn straight line becomes two corners; a real bend is kept', () => {
  const wobbly = Array.from({ length: 50 }, (_, i) => [i, (i % 2) * 0.05]);
  assert.equal(D.simplify(wobbly, 0.1).length, 2);
  const bent = [...Array.from({ length: 20 }, (_, i) => [i, 0]), ...Array.from({ length: 20 }, (_, i) => [19, i + 1])];
  const s = D.simplify(bent, 0.1);
  assert.equal(s.length, 3);
  assert.deepEqual(s[1], [19, 0]);
});

test('a fence loop is edited as corners and stored with its first corner repeated', () => {
  const loop = fence('l', [[0, 0], [10, 0], [10, 10], [0, 0]]);
  assert.ok(D.isLoop(loop.points));
  const { nodes, closed } = D.editNodes(loop);
  assert.equal(closed, true);
  assert.equal(nodes.length, 3);
  const moved = D.moveNode(nodes, 0, [-1, -1]);
  assert.deepEqual(D.storedPoints('fence', moved, true), [[-1, -1], [10, 0], [10, 10], [-1, -1]]);
  // zones never repeat their first corner
  const zone = { id: 'z', kind: 'zone', name: 'z', points: [[0, 0], [10, 0], [10, 10]] };
  assert.equal(D.editNodes(zone).closed, true);
  assert.deepEqual(D.storedPoints('zone', D.editNodes(zone).nodes, true), zone.points);
  // an open fence stays open
  assert.equal(D.editNodes(fence('o', [[0, 0], [5, 0]])).closed, false);
});

test('corners can be added on any side, including the closing side of a loop, and removed down to the minimum', () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const mids = D.midpoints(sq, true);
  assert.equal(mids.length, 4);
  assert.deepEqual(mids[3], [0, 5]);
  assert.equal(D.midpoints(sq, false).length, 3);
  const more = D.insertNode(sq, 3, mids[3]);
  assert.deepEqual(more, [[0, 0], [10, 0], [10, 10], [0, 10], [0, 5]]);
  const fewer = D.removeNode(more, 4, true);
  assert.deepEqual(fewer, sq);
  assert.equal(D.removeNode([[0, 0], [1, 0], [1, 1]], 0, true), null);
  assert.equal(D.removeNode([[0, 0], [1, 0]], 0, false), null);
  assert.deepEqual(D.removeNode([[0, 0], [1, 0], [2, 0]], 1, false), [[0, 0], [2, 0]]);
});

test('fewer corners keeps a hand-drawn loop closed and its shape', () => {
  const circle = Array.from({ length: 80 }, (_, i) => [Math.cos((i / 80) * Math.PI * 2) * 20, Math.sin((i / 80) * Math.PI * 2) * 20]);
  const s = D.simplifyNodes(circle, true, 0.5);
  assert.ok(s.length >= 8 && s.length < 40, `${s.length} corners`);
  for (const p of s) assert.ok(Math.abs(Math.hypot(...p) - 20) < 1e-9);
});

test('a double-click does not leave two corners on top of each other', () => {
  assert.deepEqual(D.dedupe([[0, 0], [5, 0], [5, 0.01], [9, 0]], 0.1), [[0, 0], [5, 0], [9, 0]]);
});
