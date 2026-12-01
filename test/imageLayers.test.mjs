// Your own pictures on the land: the projective map onto four corners, moving and turning them,
// and lining a picture up from matched points. Pure maths, no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  squareToQuad, apply, invert, groundToImage, onImage, rectQuad, fitToSite, squareUp, quadAngle, quadWidth,
  moveQuad, rotateQuad, scaleQuad, centre, isConvex, fitMatches, initialLayers, SATELLITE_ID,
} from '../src/lib/imageLayers.ts';

const near = (a, b, tol = 1e-6, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b}`);
const nearPt = (p, q, tol = 1e-6) => { near(p[0], q[0], tol, 'x'); near(p[1], q[1], tol, 'y'); };
// a photo taken at an angle: no two sides parallel
const SKEWED = [[-10, 12], [30, 8], [25, -20], [-12, -15]];

test('the picture corners land on the four corners, and back again', () => {
  const H = squareToQuad(SKEWED);
  [[0, 0], [1, 0], [1, 1], [0, 1]].forEach((uv, i) => nearPt(apply(H, uv), SKEWED[i]));
  const p = apply(H, [0.3, 0.7]);
  nearPt(groundToImage(SKEWED, p), [0.3, 0.7]);
  nearPt(apply(invert(H), apply(H, [0.9, 0.1])), [0.9, 0.1]);
  assert.ok(onImage(groundToImage(SKEWED, centre(SKEWED))));
  assert.ok(!onImage(groundToImage(SKEWED, [40, 40])));
});

test('a new picture fits the site with its own proportions, upright, north at the top', () => {
  const q = fitToSite([400, 300], 200);
  near(quadWidth(q), 180);
  near(q[0][1] - q[3][1], 135, 1e-9, 'height');
  assert.ok(q[0][1] > q[3][1], 'the top edge is to the north');
  near(quadAngle(q), 0);
  const tall = fitToSite([300, 600], 200);
  near(tall[0][1] - tall[3][1], 180, 1e-9, 'a tall picture fits by its height');
});

test('move, turn (clockwise) and resize keep the shape; Square it up undoes corner pulling', () => {
  const q = rectQuad([400, 200], 40, [5, -5]);
  nearPt(centre(moveQuad(q, 3, 4)), [8, -1]);
  const t = rotateQuad(q, 90);
  near(quadAngle(t), 90);
  assert.ok(t[0][1] > t[1][1], 'turned clockwise, the top edge now points south');
  near(quadWidth(scaleQuad(q, 2)), 80);
  const pulled = q.map((p, i) => (i === 2 ? [p[0] + 6, p[1] - 3] : p));
  const sq = squareUp(rotateQuad(pulled, 30), [400, 200]);
  near(quadAngle(sq), 30, 1e-6, 'keeps the turn');
  near(Math.hypot(sq[1][0] - sq[2][0], sq[1][1] - sq[2][1]), quadWidth(sq) / 2, 1e-6, 'back to the 2:1 picture');
});

test('a corner pulled across the picture is caught as folded', () => {
  assert.ok(isConvex(SKEWED));
  assert.ok(!isConvex([[0, 10], [10, 10], [-2, 12], [0, 0]]));
  assert.ok(!isConvex([[0, 0], [10, 0], [20, 0], [0, -10]]), 'three corners on a line');
});

test('matched points line the picture up: 2 move-turn-resize, 3 skew, 4 straighten a slanted photo', () => {
  const px = [400, 300];
  const H = squareToQuad(SKEWED);
  // spots on the picture, in pixels from its top-left, and where they really are on the ground
  const pairs = [[10, 20], [390, 15], [380, 290], [20, 280], [200, 150]].map(([x, y]) => ({ px: [x, y], map: apply(H, [x / 400, y / 300]) }));
  assert.equal(fitMatches(pairs.slice(0, 1), px), null, 'one pair is not enough');
  const two = fitMatches(pairs.slice(0, 2), px);
  assert.equal(two.kind, 'similar');
  nearPt(apply(squareToQuad(two.corners), [10 / 400, 20 / 300]), pairs[0].map, 1e-6);
  nearPt(apply(squareToQuad(two.corners), [390 / 400, 15 / 300]), pairs[1].map, 1e-6);
  assert.equal(fitMatches(pairs.slice(0, 3), px).kind, 'affine');
  const four = fitMatches(pairs.slice(0, 4), px);
  assert.equal(four.kind, 'perspective');
  four.corners.forEach((c, i) => nearPt(c, SKEWED[i], 1e-6));
  const five = fitMatches(pairs, px);
  near(five.errorM, 0, 1e-6, 'five consistent points agree');
  // keeping the shape: a least-squares move, turn and resize, with an honest average error
  const kept = fitMatches(pairs, px, 'similar');
  assert.equal(kept.kind, 'similar');
  assert.ok(kept.errorM > 0.1, 'a slanted photo cannot match exactly without perspective');
  near(Math.hypot(kept.corners[1][0] - kept.corners[0][0], kept.corners[1][1] - kept.corners[0][1]) * 3 / 4,
    Math.hypot(kept.corners[3][0] - kept.corners[0][0], kept.corners[3][1] - kept.corners[0][1]), 1e-6, 'keeps the 4:3 shape');
});

test('a picture matched the right way up is not mirrored', () => {
  // the same picture, simply moved and turned 30 degrees: picture y runs down, map y runs north
  const truth = rectQuad([200, 100], 20, [50, 40], 30);
  const H = squareToQuad(truth);
  const pairs = [[20, 10], [180, 90]].map(([x, y]) => ({ px: [x, y], map: apply(H, [x / 200, y / 100]) }));
  fitMatches(pairs, [200, 100]).corners.forEach((c, i) => nearPt(c, truth[i], 1e-6));
});

test('the same spot twice gives nothing to fit', () => {
  assert.equal(fitMatches([{ px: [1, 1], map: [0, 0] }, { px: [1, 1], map: [5, 5] }], [10, 10]), null);
  assert.equal(fitMatches([{ px: [1, 1], map: [0, 0] }, { px: [5, 5], map: [0, 0] }], [10, 10]), null);
});

test('older projects open with the satellite photo as their only picture, keeping its switch and opacity', () => {
  const l = initialLayers({ settings: { satellite: false, imageOpacity: 0.4 } });
  assert.deepEqual(l.map((x) => [x.id, x.kind, x.visible, x.opacity]), [[SATELLITE_ID, 'satellite', false, 0.4]]);
  const own = { id: 'a', kind: 'custom', name: 'Drone', visible: true, opacity: 1, file: 'a.jpg', px: [10, 10], corners: rectQuad([10, 10], 5) };
  const kept = initialLayers({ imageLayers: [own, { id: SATELLITE_ID, kind: 'satellite', name: 'Satellite photo', visible: true, opacity: 1 }], settings: {} });
  assert.deepEqual(kept.map((x) => x.id), ['a', SATELLITE_ID], 'a saved order is kept');
  assert.equal(initialLayers({ imageLayers: [{ ...own, file: undefined }], settings: {} }).length, 1, 'a broken layer is dropped');
});
