// Independent checks for the finite structure window. The oracle works in
// fractional coordinates; neither planeFamily nor projectedColumns builds it.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const S = require('../science/crystal-structure.js');
const C = require('../science/core.js');
const ca = Math.sqrt(8 / 3);
const close = (x, y) => assert(Math.abs(x - y) < 1e-10, x + ' != ' + y);
const normalize = (v) => v.map((x) => x / Math.hypot(...v));
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const subtract = (a, b) => a.map((x, i) => x - b[i]);
function faceOn([x, y, z]) {
  return z < -1 + 1e-12 ? [1, 0, 0, 0] : normalize([y, -x, 0, 1 + z]);
}
const data = { window: { KIKUCHI_LITE: { sets: {} } } };
for (const name of ['model-drawings.js', 'model-hcp.js']) {
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', name), 'utf8'), data);
}
const models = ['FCC', 'BCC', 'HCP'];

// In units of a/6 for cubic sites, or 1/6 of a1, a2 and c.
// Equal integer cross products mean that two sites differ along this ray.
function columnKey([x, y, z], [u, v, w]) {
  return [y * w - z * v, z * u - x * w, x * v - y * u].join(',');
}

// Cubic cuts are a square, a rectangle or a regular hexagon.
// The HCP prism has circumradius 1. Inclined sections cast either the full
// hexagon, half the hexagon, or its central rectangle onto the basal plane.
function sectionArea(hex, basal, l, normal) {
  const root3 = Math.sqrt(3);
  if (!hex) return [0, 4, 4 * Math.SQRT2, 3 * root3][normal.filter((x) => x !== 0).length];
  if (!l) return (basal === 1 ? 2 : root3) * ca;
  const footprint = basal === 3 ? root3 : 1.5 * root3 * (basal && Math.abs(l) === 1 ? 0.5 : 1);
  return footprint / Math.abs(normal[2]);
}

for (const crystal of models) {
  const hex = crystal === 'HCP';
  const geometry = S.structure(crystal);
  const faces = (hex ? data.window.KIKUCHI_HCP : data.window.KIKUCHI_MODEL).faces;
  test(crystal + ' all 26 signed atlas axes give exact column memberships, depths and locks', () => {
    assert.equal(new Set(faces.map((f) => f.hkl.join(','))).size, 26);
    for (const face of faces) {
      const [u, v, t, w] = face.hkl;
      const ray = hex ? [u - t, v - t, w] : [u, v, t];
      const axis = normalize(hex ? [1.5 * u, (Math.sqrt(3) * (v - t)) / 2, w * ca] : ray);
      face.normal.forEach((value, i) => close(value, axis[i]));
      const scene = S.scene({ crystal, quaternion: faceOn(axis), referenceDirections: [face.hkl] }, geometry);
      assert.equal(S.label(scene.directionIndices), face.label);
      const ref = S.captureReference(scene);
      assert.equal(Boolean(ref.plane), !hex || !w || (!u && !v));
      if (ref.plane) assert.equal(ref.plane.indices.join(','), face.hkl.join(','));
      const byRay = new Map();
      for (const atom of scene.atoms) {
        const fractional = atom.fractional.map((x) => Math.round(x * 6));
        const key = columnKey(fractional, ray);
        if (!byRay.has(key)) byRay.set(key, []);
        byRay.get(key).push(atom.id);
        close(atom.view[2], dot(axis, subtract(atom.position, geometry.center)));
      }
      const signature = (groups) => [...groups].map((ids) => ids.slice().sort().join(',')).sort();
      const expected = signature(byRay.values());
      for (const state of [
        scene,
        S.scene({ crystal, quaternion: faceOn(axis).map((x) => +x.toFixed(6)) }, geometry),
      ]) {
        assert.deepEqual(signature(state.columns.map((c) => c.atoms.map((a) => a.id))), expected);
      }
    }
  });

  test(crystal + ' all signed geometric sections obey fractional intercepts and analytical d/a', () => {
    // Enumerate by index bounds, independently of symmetry operations.
    let count = 0;
    for (let h = -2; h <= 2; h++)
      for (let k = -2; k <= 2; k++)
        for (let l = -2; l <= 2; l++) {
          const basal = h * h + h * k + k * k;
          if (
            hex
              ? !((basal === 0 && Math.abs(l) === 1) || basal === 1 || (basal === 3 && Math.abs(l) !== 1))
              : Math.max(Math.abs(h), Math.abs(k), Math.abs(l)) !== 1
          )
            continue;
          const indices = hex ? [h, k, -h - k, l] : [h, k, l];
          const spacing = 1 / Math.sqrt(hex ? (4 * basal) / 3 + (l * l) / (ca * ca) : h * h + k * k + l * l);
          close(C.reflection(crystal, indices).d, spacing);
          const normal = normalize(hex ? [h, (h + 2 * k) / Math.sqrt(3), l / ca] : indices);
          const section = S.scene({ crystal, quaternion: faceOn(normal) }, geometry).plane;
          assert.equal(section.indices.join(','), indices.join(','));
          close(1 / Math.hypot(...section.g), spacing);
          assert(Number.isInteger(section.offset));
          const height = section.offset - (hex ? l / 2 : 0);
          assert(Math.abs(height) <= 0.5);
          assert(section.polygon.length >= 3);
          let twiceArea = 0;
          for (const [i, [x, y, z]] of section.polygon.entries()) {
            const frac = hex ? [x + y / Math.sqrt(3), (2 * y) / Math.sqrt(3), z / ca] : [x, y, z];
            close(dot([h, k, l], frac), section.offset);
            close(section.view[i][2], height * spacing);
            const [px, py] = section.view[i];
            const [qx, qy] = section.view[(i + 1) % section.view.length];
            twiceArea += px * qy - py * qx;
          }
          close(twiceArea / 2, sectionArea(hex, basal, l, normal));
          // A section through the finite crop actually passes through lattice sites.
          const onPlane = geometry.atoms.filter(
            (atom) => Math.abs(dot([h, k, l], atom.fractional) - section.offset) < 1e-10
          );
          assert(onPlane.length >= 3);
          count++;
        }
    assert.equal(count, hex ? 50 : 26);
  });
}

test('a barely tilted column cannot be colored coincident and immediately report separated', () => {
  for (const crystal of ['FCC', 'BCC']) {
    const scene = S.scene({ crystal, quaternion: [0.000003, 0, 0, 1] });
    for (const col of scene.columns) {
      const selection = S.captureColumn(scene, col);
      assert(S.columnView(scene, selection).coincident, crystal + ' ' + selection.ids);
    }
  }
});
