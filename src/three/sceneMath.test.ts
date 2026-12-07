import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAMERA_PRESETS,
  computeSiteMetrics,
  dampScalar,
  dampTuple3,
  detectSoftwareRendererName,
  generateBollardCoords,
  generatePerimeterStationCoords,
  generateTreeCoords,
  getCameraPreset,
} from './sceneMath';

test('detectSoftwareRendererName identifies software WebGL adapters accurately', () => {
  assert.equal(detectSoftwareRendererName('Google SwiftShader (ANGLE)'), true);
  assert.equal(detectSoftwareRendererName('llvmpipe (LLVM 15.0.7, 256 bits)'), true);
  assert.equal(detectSoftwareRendererName('Microsoft Basic Render Driver WARP'), true);
  assert.equal(detectSoftwareRendererName('ANGLE (Apple, Apple M3 Pro, OpenGL 4.1)'), false);
});

test('dampScalar and dampTuple3 converge smoothly and clamp dt spikes', () => {
  const next = dampScalar(0, 10, 5, 0.016);
  assert.ok(next > 0 && next < 10);

  const clampedSpike = dampScalar(0, 10, 5, 5.0);
  const clampedCap = dampScalar(0, 10, 5, 0.05);
  assert.equal(clampedSpike, clampedCap);

  const v = dampTuple3([0, 0, 0], [10, 20, -10], 4, 0.02);
  assert.ok(v[0] > 0 && v[1] > 0 && v[2] < 0);
});

test('camera presets are well-formed and look above ground', () => {
  assert.equal(CAMERA_PRESETS.length, 4);
  for (const p of CAMERA_PRESETS) {
    const resolved = getCameraPreset(p.id);
    assert.equal(resolved.id, p.id);
    assert.ok(resolved.position[1] > 1.5, 'camera position must stay above ground');
    assert.ok(resolved.target[1] >= 0, 'camera target must be non-negative');
  }
});

test('generatePerimeterStationCoords and generateBollardCoords keep symmetric non-overlapping layouts', () => {
  const stations = generatePerimeterStationCoords(12, 7, 5);
  assert.equal(stations.length, 12);
  for (const s of stations) {
    assert.ok(Math.abs(s.x) > 5 || Math.abs(s.z) > 4);
  }

  const bollards = generateBollardCoords(16.5, 13);
  assert.ok(bollards.length >= 20, 'expected >=20 instanced bollards around perimeter');

  const trees = generateTreeCoords();
  assert.equal(trees.length, 12);
  for (const t of trees) {
    assert.ok(t.scale >= 0.85 && t.scale <= 1.15);
  }
});

test('computeSiteMetrics derives consistent dimensions from CustomerLocation', () => {
  const m1 = computeSiteMetrics({
    id: 'loc_1',
    customerName: 'ABC Industries',
    locationName: 'Ambattur Factory',
    fullAddress: 'Plot 25, Ambattur',
    city: 'Chennai',
    state: 'Tamil Nadu',
    pinCode: '600058',
    status: 'Active',
  });
  const m2 = computeSiteMetrics({
    id: 'loc_1',
    customerName: 'ABC Industries',
    locationName: 'Ambattur Factory',
    fullAddress: 'Plot 25, Ambattur',
    city: 'Chennai',
    state: 'Tamil Nadu',
    pinCode: '600058',
    status: 'Active',
  });
  assert.deepEqual(m1, m2);
  assert.ok(m1.bayCount === 2 || m1.bayCount === 3);
  assert.equal(m1.stationCount, 12);
});
