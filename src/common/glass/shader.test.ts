import assert from 'node:assert/strict';
import test from 'node:test';
import { glassContour } from './contour.ts';
import { glassRimLight, liquidGlassSample, normalizeLiquidGlassField } from './shader.ts';

const sample = (x: number, y: number) => liquidGlassSample(glassContour(x, y, 760, 560, 38, 4), 26);

test('the bevel follows the squircle and bends both sides of each corner inward', () => {
  const topLeft = sample(9, 9);
  const bottomRight = sample(751, 551);
  assert.ok(topLeft.x > 0 && topLeft.y > 0);
  assert.equal(topLeft.x, -bottomRight.x);
  assert.equal(topLeft.y, -bottomRight.y);
});

test('refraction fades from the straight rim into a stationary reading area', () => {
  const edge = sample(1, 280);
  const shoulder = sample(14, 280);
  assert.ok(edge.x > shoulder.x && shoulder.x > 0);
  assert.ok(edge.y === 0);
  assert.ok(sample(27, 280).x === 0);
  assert.ok(sample(380, 280).y === 0);
  assert.ok(sample(380, 1).y > 0);
});

test('the optical bevel bends sharply at the edge and weakens toward its center', () => {
  assert.ok(sample(1, 280).x > 30);
  assert.ok(sample(9, 280).x < sample(1, 280).x / 2);
  assert.deepEqual(sample(0, 0), { x: 0, y: 0 });
});

test('the rim light follows the top and bottom and fades at the sides', () => {
  const light = (x: number, y: number) => glassRimLight(glassContour(x, y, 760, 560, 38, 4), .5);
  assert.ok(light(380, .5) > .4);
  assert.equal(light(380, .5), light(380, 559.5));
  assert.ok(light(380, 2) > light(380, 5));
  assert.equal(light(.5, 280), 0);
  assert.equal(light(380, 8), 0);
});

test('the field encodes the full signed displacement range without clipping the bevel', () => {
  const xs = new Float32Array([-4, -1, 0, 1, 4]);
  const ys = new Float32Array([4, 1, 0, -1, -4]);
  const scale = normalizeLiquidGlassField(xs, ys);
  assert.equal(scale, 8);
  const decode = (value: number) => (value / 255 - .5) * scale;
  assert.deepEqual(Array.from(xs, decode), [-4, -1, 0, 1, 4]);
  assert.deepEqual(Array.from(ys, decode), [4, 1, 0, -1, -4]);
  // The borrowed PNG packing reserves alpha .5..1 for Y; alpha 0 loses X, too.
  assert.ok(Array.from(ys).every(value => 127.5 + value / 2 >= 127.5));
});
