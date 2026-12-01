// Your own pictures laid on the land: a drone photo, a scanned plan, a hand sketch. Each one sits
// on the ground by its four corners (local metres, x east, y north), so it can be moved, turned
// and resized as a whole, or pulled corner by corner to straighten a photo taken at an angle.
// Pure maths, no browser: the projective map between the picture and the ground, and fitting
// that map to points the person matches on the picture and on the map.
import type { ImageLayer, Project } from './types.ts';

export type Pt = [number, number];
/** the image's top-left, top-right, bottom-right and bottom-left corners on the ground */
export type Quad = [Pt, Pt, Pt, Pt];
/** a 3 by 3 matrix, row by row */
export type Mat3 = number[];

export const SATELLITE_ID = 'satellite';

/** The layer list a project opens with: older projects only had the satellite switch. */
export function initialLayers(p: Pick<Project, 'imageLayers' | 'settings'>): ImageLayer[] {
  const list = (p.imageLayers || []).filter((l) => l.kind === 'satellite' || (l.file && l.corners && l.px));
  if (!list.some((l) => l.kind === 'satellite')) {
    list.unshift({ id: SATELLITE_ID, kind: 'satellite', name: 'Satellite photo', visible: p.settings?.satellite ?? true, opacity: p.settings?.imageOpacity ?? 1 });
  }
  return list;
}

/** The projective map from the unit square (u to the right, v down the picture) onto the quad. */
export function squareToQuad(q: Quad): Mat3 {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  let g = 0, h = 0;
  if (Math.abs(sx) > 1e-12 || Math.abs(sy) > 1e-12) {
    const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2;
    const den = dx1 * dy2 - dx2 * dy1;
    g = (sx * dy2 - dx2 * sy) / den;
    h = (dx1 * sy - sx * dy1) / den;
  }
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
}

export function apply(m: Mat3, p: Pt): Pt {
  const w = m[6] * p[0] + m[7] * p[1] + m[8];
  return [(m[0] * p[0] + m[1] * p[1] + m[2]) / w, (m[3] * p[0] + m[4] * p[1] + m[5]) / w];
}

export function invert(m: Mat3): Mat3 {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  const k = 1 / det;
  return [A * k, -(b * i - c * h) * k, (b * f - c * e) * k, B * k, (a * i - c * g) * k, -(a * f - c * d) * k, C * k, -(a * h - b * g) * k, (a * e - b * d) * k];
}

export const mul = (a: Mat3, b: Mat3): Mat3 => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]));

/** Where a point on the ground falls on the picture, as (u, v) from 0 to 1; null behind the picture's horizon. */
export function groundToImage(q: Quad, p: Pt): Pt | null {
  const m = invert(squareToQuad(q));
  const w = m[6] * p[0] + m[7] * p[1] + m[8];
  if (!(w > 0) && !(w < 0)) return null;
  return apply(m, p);
}

export const onImage = (uv: Pt | null) => !!uv && uv[0] >= 0 && uv[0] <= 1 && uv[1] >= 0 && uv[1] <= 1;

// ------------------------------------------------------------------ moving the quad as a whole
export const centre = (q: Quad): Pt => [(q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4];
const map4 = (q: Quad, f: (p: Pt) => Pt) => q.map(f) as Quad;
export const moveQuad = (q: Quad, dx: number, dy: number) => map4(q, ([x, y]) => [x + dx, y + dy]);
export const scaleQuad = (q: Quad, k: number, about: Pt = centre(q)) => map4(q, ([x, y]) => [about[0] + (x - about[0]) * k, about[1] + (y - about[1]) * k]);
/** turns it clockwise, seen from above, like every other rotation in the app */
export function rotateQuad(q: Quad, deg: number, about: Pt = centre(q)): Quad {
  const a = (-deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return map4(q, ([x, y]) => { const dx = x - about[0], dy = y - about[1]; return [about[0] + dx * c - dy * s, about[1] + dx * s + dy * c]; });
}
/** how far the picture's top edge is turned clockwise from pointing east, in degrees 0 to 360 */
export function quadAngle(q: Quad) {
  const dx = q[1][0] - q[0][0], dy = q[1][1] - q[0][1];
  return ((-Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
}
/** the picture's width on the ground: the mean of its top and bottom edges */
export const quadWidth = (q: Quad) => (Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) + Math.hypot(q[2][0] - q[3][0], q[2][1] - q[3][1])) / 2;

/** An upright rectangle with the picture's own proportions, centred on a point. */
export function rectQuad(px: [number, number], width: number, at: Pt = [0, 0], deg = 0): Quad {
  const hw = width / 2, hh = (width * px[1]) / px[0] / 2;
  const q: Quad = [[at[0] - hw, at[1] + hh], [at[0] + hw, at[1] + hh], [at[0] + hw, at[1] - hh], [at[0] - hw, at[1] - hh]];
  return deg ? rotateQuad(q, deg, at) : q;
}
/** A new picture fills most of the site, keeping its proportions. */
export function fitToSite(px: [number, number], size: number): Quad {
  const aspect = px[1] / px[0];
  return rectQuad(px, aspect > 1 ? (size * 0.9) / aspect : size * 0.9);
}
/** Takes away any corner pulling: back to a true rectangle, same middle, turn and width. */
export const squareUp = (q: Quad, px: [number, number]) => rectQuad(px, quadWidth(q), centre(q), quadAngle(q));

/** A quad the picture can be drawn on: four corners going round one way, none folded in. */
export function isConvex(q: Quad) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(z) < 1e-9) return false;
    if (sign && Math.sign(z) !== sign) return false;
    sign = Math.sign(z);
  }
  return true;
}

// ------------------------------------------------------------------ fitting to matched points
/**
 * Matched points: a spot on the picture, in pixels from its top-left, and the same spot on the
 * ground. Two pairs fit a move, turn and resize; three also allow a skew; four or more also
 * perspective, which straightens a photo taken at an angle.
 */
export interface Match { px: Pt; map: Pt }
export interface Fit { corners: Quad; kind: 'similar' | 'affine' | 'perspective'; errorM: number | null }

function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

/** least squares: the normal equations of an over-determined system */
function leastSquares(rows: number[][], rhs: number[]) {
  const n = rows[0].length;
  const A = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => rows.reduce((t, r) => t + r[i] * r[j], 0)));
  const b = Array.from({ length: n }, (_, i) => rows.reduce((t, r, k) => t + r[i] * rhs[k], 0));
  return solve(A, b);
}

/** moves a point set to its centre and scales it to a mean distance of the square root of 2 */
function normaliser(ps: Pt[]): Mat3 {
  const cx = ps.reduce((t, p) => t + p[0], 0) / ps.length, cy = ps.reduce((t, p) => t + p[1], 0) / ps.length;
  const d = ps.reduce((t, p) => t + Math.hypot(p[0] - cx, p[1] - cy), 0) / ps.length || 1;
  const s = Math.SQRT2 / d;
  return [s, 0, -s * cx, 0, s, -s * cy, 0, 0, 1];
}

/** The picture-to-ground map for the matched points, in picture pixels with y turned up. */
function fitMatrix(src: Pt[], dst: Pt[], kind: Fit['kind']): Mat3 | null {
  const T1 = normaliser(src), T2 = normaliser(dst);
  const s = src.map((p) => apply(T1, p)), d = dst.map((p) => apply(T2, p));
  let H: Mat3 | null = null;
  if (kind === 'similar') {
    // x' = a x - b y + c, y' = b x + a y + e: the rows of each pair, solved for a, b, c, e
    const rows: number[][] = [], rhs: number[] = [];
    s.forEach(([x, y], i) => { rows.push([x, -y, 1, 0]); rhs.push(d[i][0]); rows.push([y, x, 0, 1]); rhs.push(d[i][1]); });
    const v = leastSquares(rows, rhs);
    if (v) H = [v[0], -v[1], v[2], v[1], v[0], v[3], 0, 0, 1];
  } else if (kind === 'affine') {
    const rows: number[][] = [], rhs: number[] = [];
    s.forEach(([x, y], i) => { rows.push([x, y, 1, 0, 0, 0]); rhs.push(d[i][0]); rows.push([0, 0, 0, x, y, 1]); rhs.push(d[i][1]); });
    const v = leastSquares(rows, rhs);
    if (v) H = [...v, 0, 0, 1];
  } else {
    const rows: number[][] = [], rhs: number[] = [];
    s.forEach(([x, y], i) => {
      const [X, Y] = d[i];
      rows.push([x, y, 1, 0, 0, 0, -x * X, -y * X]); rhs.push(X);
      rows.push([0, 0, 0, x, y, 1, -x * Y, -y * Y]); rhs.push(Y);
    });
    const v = leastSquares(rows, rhs);
    if (v) H = [...v, 1];
  }
  if (!H || H.some((x) => !Number.isFinite(x))) return null;
  return mul(invert(T2), mul(H, T1));
}

/** `most` caps the fit: 'similar' keeps the picture's shape however many points there are. */
export function fitMatches(pairs: Match[], px: [number, number], most: Fit['kind'] = 'perspective'): Fit | null {
  const n = pairs.length;
  if (n < 2) return null;
  const src = pairs.map((m) => [m.px[0], -m.px[1]] as Pt), dst = pairs.map((m) => m.map);
  // two picture spots or two map spots in the same place give nothing to fit
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (Math.hypot(src[i][0] - src[j][0], src[i][1] - src[j][1]) < 1e-6 || Math.hypot(dst[i][0] - dst[j][0], dst[i][1] - dst[j][1]) < 1e-6) return null;
  }
  const order: Fit['kind'][] = ['perspective', 'affine', 'similar'];
  const allowed: Fit['kind'] = n >= 4 ? 'perspective' : n === 3 ? 'affine' : 'similar';
  // the richest fit the points allow, stepping down when it would fold the picture over
  for (const kind of order.slice(Math.max(order.indexOf(allowed), order.indexOf(most)))) {
    const H = fitMatrix(src, dst, kind);
    if (!H) continue;
    const [w, h] = px;
    const corners = ([[0, 0], [w, 0], [w, -h], [0, -h]] as Pt[]).map((p) => apply(H, p)) as Quad;
    if (!corners.every((c) => Number.isFinite(c[0]) && Number.isFinite(c[1])) || !isConvex(corners)) continue;
    const exact = kind === 'perspective' ? 4 : kind === 'affine' ? 3 : 2;
    const errorM = n > exact ? src.reduce((t, p, i) => { const q = apply(H, p); return t + Math.hypot(q[0] - dst[i][0], q[1] - dst[i][1]); }, 0) / n : null;
    return { corners, kind, errorM };
  }
  return null;
}
