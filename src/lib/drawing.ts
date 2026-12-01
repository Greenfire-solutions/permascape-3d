// Drawing helpers for lines and shapes: snapping to what is already drawn, locking angles,
// tidying freehand strokes, and editing the corners of a line or a closed shape.
// Pure geometry in local metres, no React and no three.js.

import type { Feature, FeatureKind } from './types';

export type Pt = [number, number];

/** Features whose corners can be dragged, added and removed after drawing. */
export const EDITABLE_KINDS: FeatureKind[] = ['fence', 'path', 'zone', 'paddock', 'boundary'];
/** Of those, the ones that are always closed shapes. */
export const RING_KINDS: FeatureKind[] = ['zone', 'paddock', 'boundary'];
/** Features a new line can snap onto. */
export const SNAP_KINDS: FeatureKind[] = ['fence', 'path', 'zone', 'paddock', 'boundary'];

const same = (a: Pt, b: Pt, eps = 1e-6) => Math.abs(a[0] - b[0]) < eps && Math.abs(a[1] - b[1]) < eps;

/** A line whose last point sits on its first: a fence or path drawn as a loop. */
export const isLoop = (pts: Pt[]) => pts.length >= 4 && same(pts[0], pts[pts.length - 1]);

/** The corners a person edits: a loop's repeated last point is left out. */
export function editNodes(f: Feature): { nodes: Pt[]; closed: boolean } {
  if (RING_KINDS.includes(f.kind)) return { nodes: f.points, closed: true };
  if (isLoop(f.points)) return { nodes: f.points.slice(0, -1), closed: true };
  return { nodes: f.points, closed: false };
}

/** Back from edited corners to stored points: a fence or path loop repeats its first point. */
export function storedPoints(kind: FeatureKind, nodes: Pt[], closed: boolean): Pt[] {
  if (closed && !RING_KINDS.includes(kind)) return [...nodes, nodes[0]];
  return nodes;
}

/** The fewest corners a shape can have. */
export const minNodes = (closed: boolean) => (closed ? 3 : 2);

export function moveNode(nodes: Pt[], i: number, p: Pt): Pt[] {
  return nodes.map((n, k) => (k === i ? p : n));
}

/** A new corner after corner i (on a closed shape, after the last corner closes the ring). */
export function insertNode(nodes: Pt[], i: number, p: Pt): Pt[] {
  return [...nodes.slice(0, i + 1), p, ...nodes.slice(i + 1)];
}

/** Takes a corner out, unless the shape would be left with too few. */
export function removeNode(nodes: Pt[], i: number, closed: boolean): Pt[] | null {
  if (nodes.length <= minNodes(closed)) return null;
  return nodes.filter((_, k) => k !== i);
}

/** Midpoints of each side: where a new corner can be pulled out. */
export function midpoints(nodes: Pt[], closed: boolean): Pt[] {
  const out: Pt[] = [];
  const n = closed ? nodes.length : nodes.length - 1;
  for (let i = 0; i < n; i++) {
    const a = nodes[i], b = nodes[(i + 1) % nodes.length];
    out.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
  }
  return out;
}

/** Nearest point on segment a-b. */
export function closestOnSegment(p: Pt, a: Pt, b: Pt): Pt {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return [a[0] + t * dx, a[1] + t * dy];
}

export interface Snap { point: Pt; kind: 'corner' | 'edge' | 'none'; featureId?: string }

/**
 * Pulls a point onto the nearest corner of what is drawn (within tol metres), or failing that
 * onto the nearest side (within tol). `extra` adds loose points, such as the line being drawn.
 * `skip` leaves a feature out, or just one of its corners while that corner is being dragged.
 */
export function snapPoint(p: Pt, features: Feature[], tol: number, opts: { extra?: Pt[]; skip?: { id: string; node?: number } } = {}): Snap {
  let best: Snap = { point: p, kind: 'none' }, bestD = tol;
  const consider = (q: Pt, kind: 'corner' | 'edge', featureId?: string) => {
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (d <= bestD) { best = { point: [q[0], q[1]], kind, featureId }; bestD = d; }
  };
  for (const q of opts.extra || []) consider(q, 'corner');
  const shapes = features.filter((f) => SNAP_KINDS.includes(f.kind) && f.points.length >= 2);
  for (const f of shapes) {
    const { nodes } = editNodes(f);
    nodes.forEach((q, i) => { if (!(opts.skip?.id === f.id && (opts.skip.node == null || opts.skip.node === i))) consider(q, 'corner', f.id); });
  }
  if (best.kind === 'corner') return best;
  for (const f of shapes) {
    const { nodes, closed } = editNodes(f);
    if (opts.skip?.id === f.id && opts.skip.node == null) continue;
    const n = closed ? nodes.length : nodes.length - 1;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % nodes.length;
      // the sides touching a dragged corner move with it: snapping onto them would chase the pointer
      if (opts.skip?.id === f.id && (i === opts.skip.node || j === opts.skip.node)) continue;
      consider(closestOnSegment(p, nodes[i], nodes[j]), 'edge', f.id);
    }
  }
  return best;
}

/** Locks the line from `from` to `p` to the nearest `stepDeg` angle, keeping its length. */
export function lockAngle(from: Pt, p: Pt, stepDeg = 15): Pt {
  const dx = p[0] - from[0], dy = p[1] - from[1], len = Math.hypot(dx, dy);
  if (!len) return p;
  const step = (stepDeg * Math.PI) / 180;
  const a = Math.round(Math.atan2(dy, dx) / step) * step;
  return [from[0] + Math.cos(a) * len, from[1] + Math.sin(a) * len];
}

/** Douglas-Peucker: drops corners that sit within tol metres of a straight run. */
export function simplify(pts: Pt[], tol: number): Pt[] {
  if (pts.length <= 2) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let far = -1, farD = tol;
    for (let i = a + 1; i < b; i++) {
      const q = closestOnSegment(pts[i], pts[a], pts[b]);
      const d = Math.hypot(pts[i][0] - q[0], pts[i][1] - q[1]);
      if (d > farD) { far = i; farD = d; }
    }
    if (far > 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Removes corners that land on top of the one before (a double-click drops two). */
export function dedupe(pts: Pt[], tol: number): Pt[] {
  return pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > tol);
}

/** Simplifies an edited shape, keeping a loop closed and at least its minimum corners. */
export function simplifyNodes(nodes: Pt[], closed: boolean, tol: number): Pt[] {
  if (!closed) return simplify(nodes, tol);
  // split the ring at its first corner and at the corner farthest from it, then simplify each half
  let far = 1, farD = -1;
  nodes.forEach((p, i) => { const d = Math.hypot(p[0] - nodes[0][0], p[1] - nodes[0][1]); if (d > farD) { far = i; farD = d; } });
  const a = simplify(nodes.slice(0, far + 1), tol), b = simplify([...nodes.slice(far), nodes[0]], tol);
  const out = [...a, ...b.slice(1, -1)];
  return out.length >= 3 ? out : nodes;
}
