const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm');
const C = require('../science/core.js'),
  A = require('../science/atlas.js');
const S = require('../science/crystal-structure.js'),
  T = require('../science/spatial.js');
const shipped = require('../assets/hcp/geometry.json');
const labels = require('../assets/hcp/labels.json');
const window = { KIKUCHI_LITE: { sets: {} } };
for (const name of ['model-drawings.js', 'cubic-labels.js', 'model-hcp.js', 'hcp-labels.js'])
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', name), 'utf8'), { window });
const map = T.bandMap(window.KIKUCHI_HCP);
const same = (a, b) => assert(C.norm(C.sub(a, b)) < 1e-8);
const q = (axis, r) => [...C.scale(C.unit(axis), Math.sin(r / 2)), Math.cos(r / 2)];

test('Peek spacing follows actual depth, never an offset to atom positions', () => {
  for (const crystal of ['HCP', 'FCC', 'BCC']) {
    const s = S.scene({ crystal, quaternion: q(C.Z, 0.31) });
    for (const column of s.columns) {
      const ids = S.captureColumn(s, column),
        pose = T.peekPose(s, ids, 64, 6);
      if (ids.ids.length === 1) {
        assert.equal(pose, null);
        continue;
      }
      assert(pose.angle > 0 && pose.angle <= (28 * Math.PI) / 180);
      const R = C.rotation(pose.axis, pose.angle);
      const points = column.atoms.map((a) => C.mv(R, a.view));
      for (let i = 1; i < points.length; i++) {
        const d = C.sub(points[i], points[i - 1]);
        assert(Math.abs(Math.hypot(d[0], d[1]) - Math.sin(pose.angle) * C.norm(d)) < 1e-8);
      }
    }
  }
});

test('Close-packed coordinates agree at A and B, C is a different hollow, HCP returns exactly over A', () => {
  const keys = (ps) =>
    ps
      .map((p) =>
        p
          .slice(0, 2)
          .map((v) => Math.round(v * 1e7))
          .join(',')
      )
      .sort();
  for (const ca of [C.IDEAL_CA, 1.58]) {
    const { FCC, HCP } = T.closePackedLayers(ca);
    assert.deepEqual(
      FCC.map((a) => a.length),
      [13, 12, 12]
    );
    assert.deepEqual(
      HCP.map((a) => a.length),
      [13, 12, 13]
    );
    for (let i = 0; i < 2; i++) assert.deepEqual(keys(FCC[i]), keys(HCP[i]));
    assert.deepEqual(keys(HCP[2]), keys(HCP[0]));
    assert(keys(FCC[2]).every((k) => ![...keys(FCC[0]), ...keys(FCC[1])].includes(k)));
    for (let n = 0; n < 3; n++) {
      for (const p of HCP[n]) assert(Math.abs(p[2] - (n * ca) / 2) < 1e-8);
      for (const p of FCC[n]) assert(Math.abs(p[2] - n * Math.sqrt(2 / 3)) < 1e-8);
    }
  }
});

test('Layer comparison keeps roll, actual viewing direction and the same common frame on either side', () => {
  const { M, directionH } = A.comparisonMapping();
  for (const pairId of ['normal', 'dense']) {
    const RH = C.mm(
      C.rotation(C.Z, 0.74),
      pairId === 'normal' ? C.I3 : C.rotation(C.cross(directionH, C.Z), Math.PI / 2)
    );
    const s = { crystal: 'HCP', R: RH, ca: C.IDEAL_CA, comparison: { active: true, pairId } };
    for (let layer = 1; layer <= 3; layer++) {
      const h = T.layerProjection(s, layer),
        f = T.layerProjection({ ...s, crystal: 'FCC', R: C.mm(RH, M) }, layer);
      for (const material of ['FCC', 'HCP'])
        for (const row of [0, 1]) {
          for (const p of h[material][row]) assert(f[material][row].some((v) => C.norm(C.sub(v, p)) < 1e-8));
        }
      const p = T.closePackedLayers().HCP[layer - 1][0];
      const projected = C.mv(RH, C.sub(p, [0, 0, C.IDEAL_CA / 2]));
      assert(h.HCP[1].some((v) => C.norm(C.sub(v.slice(0, 2), projected.slice(0, 2))) < 1e-8));
    }
    assert.equal(T.layerProjection({ ...s, comparison: { active: false, pairId } }, 1), null);
    assert.equal(T.layerProjection({ ...s, crystal: 'BCC' }, 1), null);
    assert.equal(T.layerProjection({ ...s, R: C.rotation([1, 0, 0], 0.4) }, 2), null);
  }
});

test('Band hit geometry matches all shipped texture segments, orders and label masks', () => {
  assert.equal(map.bands.length, 25);
  assert.equal(map.byFace.flat().length, 252);
  assert.deepEqual(
    JSON.parse(JSON.stringify(window.KikuchiLabelBoxes)),
    labels.map((f) => f.labels.map((l) => l.box))
  );
  for (const b of map.bands) {
    const ref = shipped.bands.find((a) => a.id === b.id);
    // JSON serialization normalizes negative zero in symmetry equivalents.
    same(b.reflection, ref.representativeAllowedReflection.fullIndices);
    assert(C.reflection('HCP', b.reflection).allowed);
    for (const p of b.segments) {
      const face = shipped.faces[p.faceId],
        n = face.normal;
      const ex = Math.abs(n[2]) > 0.999 ? [1, 0, 0] : C.unit(C.cross(C.Z, n)),
        ey = C.cross(n, ex);
      const xy = (v) => [face.size[0] / 2 + 680 * C.dot(v, ex), face.size[1] / 2 - 680 * C.dot(v, ey)];
      const line = face.lines.find((l) => l.bandId === b.id);
      assert(line);
      assert.equal(b.color, line.color);
      same(xy(p.from), line.points[0]);
      same(xy(p.to), line.points[1]);
    }
  }
  const basal = map.bands.find((b) => b.category === 'basal');
  assert.deepEqual(basal.indices, [0, 0, 0, 1]);
  assert.deepEqual(basal.reflection, [0, 0, 0, 2]);
});

test('All selected sections obey the reciprocal equation throughout rotation, including non-basal planes', () => {
  const s = S.scene({ crystal: 'HCP', quaternion: [0, 0, 0, 1] });
  const tilted = S.scene({ crystal: 'HCP', quaternion: q([2, 4, 1], 0.91) });
  for (const b of map.bands) {
    const p = T.bandPlane(s, b),
      r = T.bandPlane(tilted, b);
    assert.equal(p.offset, r.offset);
    assert(r.view.length >= 3);
    same(p.normal, b.gHat);
    const [h, k, , l] = p.indices;
    for (const [i, v] of p.polygon.entries()) {
      const [x, y, z] = v;
      assert(Math.abs(h * x + ((h + 2 * k) * y) / Math.sqrt(3) + (l * z) / C.IDEAL_CA - p.offset) < 1e-8);
      same(r.view[i], C.mv(tilted.R, C.sub(v, s.geometry.center)));
    }
  }
  const prism = T.bandPlane(
    s,
    map.bands.find((b) => b.id === 'HCP:0,1,-1,0')
  );
  assert(prism.view.every((p) => Math.abs(p[1]) < 1e-8));
  assert.equal(s.atoms.filter((a) => Math.abs(C.dot(prism.g, a.position) - prism.offset) < 1e-8).length, 6);
  assert.equal(T.bandPlane({ ...s, crystal: 'FCC' }, map.bands[0]), null);
});

test('Only unambiguous finite segments on the touched facet can be picked', () => {
  const project = (v) => [v[0] * 150, v[1] * 150],
    pieces = map.byFace[0];
  assert.equal(T.pickBand(pieces, project, [0, 0], 6), null);
  assert.equal(T.pickBand(pieces, project, [45, 0], 6), 'HCP:0,1,-1,0');
  assert.equal(T.pickBand(pieces, project, [95, 0], 6), null);
  assert.equal(T.pickBand(pieces, project, [40, 10], 3), null);
});

for (const crystal of ['FCC', 'BCC']) {
  test(crystal + ' display covers exactly the allowed cubic lines and their signed central sections', () => {
    const fcc = crystal === 'FCC';
    const model = window.KIKUCHI_MODEL;
    const table = T.bandMap(model, crystal);
    const masks = window.KikuchiCubicLabels[crystal];
    assert.equal(masks.length, 26);
    assert.equal(table.bands.length, fcc ? 37 : 73);
    assert.equal(table.byFace.flat().length, fcc ? 408 : 792);
    const expected = new Map();
    // Independent enumeration of the whole signed Strict index box.
    for (let h = -3; h <= 3; h++) for (let k = -3; k <= 3; k++) for (let l = -3; l <= 3; l++) {
      if ((h || k || l) <= 0) continue;
      if (fcc ? ((h-k)%2 || (k-l)%2) : (h+k+l)%2) continue;
      const xyz = [h, k, l];
      const order = [3, 2, 1].find((n) => xyz.every((v) => !(v % n)));
      const key = xyz.map((v) => v / order).join(',');
      if (!expected.has(key) || Math.hypot(...xyz) < Math.hypot(...expected.get(key))) expected.set(key, xyz);
    }
    const scene = S.scene({ crystal, quaternion: q([2, -3, 1], 0.79) });
    for (const b of table.bands) {
      const key = b.indices.join(',');
      assert.equal(b.id, crystal + ':' + key);
      same(b.reflection, expected.get(key));
      expected.delete(key);
      const section = T.bandPlane(scene, b);
      assert.equal(section.offset, 0);
      same(section.g, b.indices);
      same(section.normal, b.gHat);
      assert(section.view.length >= 3);
      for (const [i, p] of section.polygon.entries()) {
        assert(Math.abs(C.dot(p, b.indices)) < 1e-8);
        same(section.view[i], C.mv(scene.R, p));
      }
      for (const p of b.segments) {
        assert(table.byFace[p.faceId].includes(p));
        for (const v of [p.from, p.to]) assert(Math.abs(C.dot(v, b.indices)) < 1e-8);
      }
      assert.equal(T.bandPlane({ ...scene, crystal: fcc ? 'BCC' : 'FCC' }, b), null);
    }
    assert.equal(expected.size, 0);
    for (const face of model.faces) {
      const [x, y] = face.imagePolygon.reduce((sum, p) => C.add(sum, C.scale(p, 1 / face.vertices.length)), [0, 0]);
      assert(masks[face.id].some(([a, b, c, d]) => a < x && x < c && b < y && y < d));
    }
  });
}

test('The three signed frames are proper rotations, close around the triangle and keep both measured axes', () => {
  const members = {
    FCC: [[1,1,1],[1,-1,0]],
    BCC: [[1,1,0],[1,-1,1]],
    HCP: [[0,0,0,1],[1,1,-2,0]]
  };
  const names = Object.keys(members);
  for (const ca of [C.IDEAL_CA, 1.57, 1.89]) for (const a of names) {
    const [normal, inPlane] = members[a];
    const g = C.unit(C.plane(a,normal,ca)), x = C.unit(C.direction(a,inPlane,ca));
    assert(Math.abs(C.dot(g,x)) < 1e-12);
    for (const b of names) {
      const M = A.relativeFrame(a,b,ca);
      assert(Math.abs(C.determinant(M) - 1) < 1e-12);
      same(C.mv(M,g), C.unit(C.plane(b,members[b][0],ca)));
      same(C.mv(M,x), C.unit(C.direction(b,members[b][1],ca)));
      const Q = S.quaternionMatrix(A.frameQuaternion(M));
      for (let i=0;i<3;i++) {
        same(Q[i], M[i]);
        same(C.mm(C.transpose(M),M)[i], C.I3[i]);
        for (const c of names)
          same(C.mm(A.relativeFrame(b,c,ca),M)[i], A.relativeFrame(a,c,ca)[i]);
      }
    }
  }
});

test('All mapped directions remain signed and only parallel reciprocal normals can follow a linked band', () => {
  const ids = ['FCC','BCC','HCP'];
  const atlas = id => id === 'HCP' ? window.KIKUCHI_HCP : window.KIKUCHI_MODEL;
  const maps = Object.fromEntries(ids.map(id => [id, T.bandMap(atlas(id),id)]));
  for (const a of ids) for (const b of ids) {
    const catalog = atlas(b).faces.map(f=>f.hkl);
    const M = A.relativeFrame(a,b);
    for (const {hkl} of atlas(a).faces) {
      const v = C.mv(M,C.unit(C.direction(a,hkl)));
      const candidate = A.parallelDirection(a,b,hkl,catalog);
      const matches = catalog.filter(d => C.dot(v,C.unit(C.direction(b,d))) > 1-1e-12);
      assert.deepEqual(candidate,matches[0] || null);
    }
    for (const band of maps[a].bands) {
      const n = C.mv(M,C.unit(C.plane(a,band.indices)));
      const candidate = A.parallelBand(a,b,band.indices,maps[b].bands);
      const matches = maps[b].bands.filter(other => Math.abs(C.dot(n,C.unit(C.plane(b,other.indices)))) > 1-1e-12);
      assert.equal(candidate,matches[0] || null);
      if (candidate) assert(C.reflection(b,candidate.reflection).allowed);
    }
  }
});
