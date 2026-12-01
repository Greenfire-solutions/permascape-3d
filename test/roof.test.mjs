// Roof options on a building: gable, single slope or flat, at 15, 30 or 45 degrees, in a roofing colour.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildObject, roofRise, shadeHeight } from '../src/lib/models.ts';
import { ROOF_COLORS } from '../src/lib/types.ts';

const house = (more = {}) => ({ id: 'h', type: 'building', name: 'House', x: 0, y: 0, rotation: 0, scale: 1, events: [], width: 8, depth: 10, height: 3, ...more });
const ctx = { viewDate: new Date('2026-06-01'), lat: 45 };
const top = (o) => new THREE.Box3().setFromObject(buildObject(o, ctx, false)).max.y;

test('an old building with no roof settings keeps a 30 degree gable', () => {
  assert.ok(Math.abs(roofRise(house()) - 4 * Math.tan(Math.PI / 6)) < 1e-9);
  assert.equal(shadeHeight(house(), ctx), 3 + roofRise(house()));
});

test('pitch and style set the roof height: a single slope climbs the full width', () => {
  assert.ok(Math.abs(roofRise(house({ roofPitch: 45 })) - 4) < 1e-9);
  assert.ok(Math.abs(roofRise(house({ roofStyle: 'shed', roofPitch: 45 })) - 8) < 1e-9);
  assert.ok(roofRise(house({ roofPitch: 15 })) < roofRise(house({ roofPitch: 30 })));
  assert.ok(roofRise(house({ roofStyle: 'flat', roofPitch: 45 })) < 0.5, 'pitch does not lift a flat roof');
});

test('the 3D model reaches the roof line, and the roof takes the chosen colour', () => {
  for (const o of [house(), house({ roofPitch: 45 }), house({ roofStyle: 'shed', roofPitch: 15 }), house({ roofStyle: 'flat' })]) {
    const t = top(o), want = 3 + roofRise(o);
    assert.ok(t >= want - 0.01 && t <= want + 0.5, `${o.roofStyle ?? 'gable'} ${o.roofPitch ?? 30}: top ${t}, roof line ${want}`);
  }
  const c = ROOF_COLORS[3].color;
  const colours = [];
  buildObject(house({ roofColor: c }), ctx, false).traverse((m) => { if (m.material?.color) colours.push('#' + m.material.color.getHexString()); });
  assert.ok(colours.includes(c));
});
