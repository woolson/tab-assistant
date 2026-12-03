import assert from 'node:assert/strict';
import test from 'node:test';
import { glassContour, glassCornerExponent } from './contour.ts';

test('the optical boundary follows CSS squircle rather than the previous circular corner', () => {
  const radius = 38;
  const exponent = glassCornerExponent('squircle');
  assert.equal(exponent, glassCornerExponent('superellipse(2)'));
  const diagonal = radius * (1 - Math.pow(.5, .25));
  const point = glassContour(diagonal, diagonal, 760, 560, radius, exponent);
  assert.ok(Math.abs(point.depth) < 1e-8);
  assert.ok(Math.abs(point.nx + Math.SQRT1_2) < 1e-8);
  const oldCircularEdge = radius * (1 - Math.SQRT1_2);
  assert.ok(glassContour(oldCircularEdge, oldCircularEdge, 760, 560, radius, exponent).depth > 3);
});

test('the highlight mask excludes the area outside the squircle', () => {
  const point = glassContour(0, 0, 760, 560, 38, 4);
  assert.ok(point.depth < 0);
});

test('the filter track and both sliders follow the same capsule curve', () => {
  const radius = 14;
  const padding = 2;
  const exponent = glassCornerExponent('superellipse(1.05)');
  const diagonalRatio = 1 - Math.pow(.5, 1 / Math.pow(2, 1.05));
  const corners = [
    { width: 320, height: 2 * (radius + padding), radius: radius + padding },
    { width: 84, height: 2 * radius, radius },
    { width: 700, height: 58, radius },
  ];
  for (const corner of corners) {
    const diagonal = corner.radius * diagonalRatio;
    const point = glassContour(diagonal, diagonal, corner.width, corner.height, corner.radius, exponent);
    assert.ok(Math.abs(point.depth) < 1e-8);
  }
});

test('unsupported corner-shape keeps a matching circular fallback', () => {
  const diagonal = 38 * (1 - Math.SQRT1_2);
  assert.equal(glassCornerExponent('round'), 2);
  assert.ok(Math.abs(glassContour(diagonal, diagonal, 760, 560, 38, glassCornerExponent('')).depth) < 1e-8);
  for (const [x, y] of [[0, 0], [10, 10], [20, 10]]) {
    const point = glassContour(x, y, 20, 20, 38, 4);
    assert.ok([point.depth, point.nx, point.ny].every(Number.isFinite));
  }
});
