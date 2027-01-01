const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../science/core.js');
const A = require('../science/atlas.js');
const golden = require('./fixtures/golden_fixtures.json');
const { dot, cross, unit, add, sub, scale, norm, mv, mm, transpose, rotation, direction4, plane4, IDEAL_CA } = C;
const I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const close = (a, b, eps = 1e-10) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}, tolerance ${eps}`);
const vec = (a, b, eps = 1e-10) => close(norm(sub(a, b)), 0, eps);
const mat = (a, b, eps = 1e-10) => a.forEach((r, i) => vec(r, b[i], eps));
const atlas = A.buildHCPAtlas();

test('HCP carrier is independently computed as 26 tangent planes / 48 vertices / 72 edges', () => {
  assert.deepEqual(atlas.validation.counts, { F: 26, V: 48, E: 72 });
  assert.deepEqual(atlas.validation.faceSizeDistribution, { 4: 6, 6: 20 });
  assert.equal(atlas.validation.euler, 2);
  assert.equal(atlas.validation.valid, true);
  close(atlas.maxChartRadiusDeg, golden.hcp_atlas.max_chart_radius_deg);
});

test('every generated vertex and face agrees with independently computed golden geometry', () => {
  assert.equal(atlas.vertices.length, golden.hcp_atlas.vertices.length);
  for (const expected of golden.hcp_atlas.vertices) assert.ok(atlas.vertices.some(v => norm(sub(v, expected)) < 1e-10));
  atlas.faces.forEach((face, i) => {
    const expected = golden.hcp_atlas.faces[i];
    vec(face.normal, expected.normal);
    vec(face.projectionCenter, expected.projection_center);
    vec(face.vertexMean, expected.vertex_mean);
    assert.equal(face.vertices.length, expected.vertex_ids.length);
    for (const index of expected.vertex_ids) assert.ok(face.vertices.some(v => norm(sub(v, golden.hcp_atlas.vertices[index])) < 1e-10));
  });
});

test('atlas direction metadata is exact, signed and built using the reference metric', () => {
  const dirs = A.referenceDirections();
  assert.equal(dirs.length, 26);
  assert.equal(new Set(dirs.map(d => d.join(','))).size, 26);
  atlas.faces.forEach((f, i) => {
    assert.deepEqual(f.referenceDirection, dirs[i]);
    assert.equal(f.referenceDirection.slice(0, 3).reduce((s, x) => s + x, 0), 0);
    vec(f.normal, unit(direction4(f.referenceDirection, f.referenceMetric.ca)));
    close(f.referenceMetric.ca, IDEAL_CA);
    close(f.planeOffset, 1);
  });
  for (const d of dirs) assert.ok(dirs.some(e => e.every((v, i) => v === -d[i])));
});

test('true plane normals, projection centers and area centroids are distinct semantics', () => {
  let nonparallel = 0;
  for (const f of atlas.faces) {
    vec(f.projectionCenter, f.normal);
    close(dot(f.normal, f.centroid), 1);
    for (const p of f.vertices) close(dot(f.normal, p), 1);
    if (norm(cross(f.normal, unit(f.centroid))) > 1e-4) nonparallel++;
  }
  assert.equal(nonparallel, 12, 'the twelve irregular inclined faces must not get normals from centroids');
});

test('carrier is convex, consistently outward wound and encloses the origin', () => {
  for (const f of atlas.faces) {
    assert.ok(f.planeOffset > 0);
    for (const p of atlas.vertices) assert.ok(dot(f.normal, p) <= 1 + 1e-10);
    for (let i = 0; i < f.vertices.length; i++) {
      const a = f.vertices[i], b = f.vertices[(i + 1) % f.vertices.length], c = f.vertices[(i + 2) % f.vertices.length];
      assert.ok(dot(f.normal, cross(sub(b, a), sub(c, b))) > 0);
    }
  }
});

test('all edges have exactly two faces with symmetric adjacency', () => {
  for (const edge of atlas.edges) {
    assert.equal(edge.faceIds.length, 2);
    const [a, b] = edge.faceIds.map(id => atlas.faces.find(f => f.id === id));
    assert.ok(a.adjacentFaceIds.includes(b.id));
    assert.ok(b.adjacentFaceIds.includes(a.id));
    for (const id of edge.vertexIds) { assert.ok(a.vertexIds.includes(id)); assert.ok(b.vertexIds.includes(id)); }
  }
});

test('geometric validator catches incorrect normal, winding and broken edge incidence', () => {
  const wrongNormal = JSON.parse(JSON.stringify(atlas));
  wrongNormal.faces[14].normal = unit(wrongNormal.faces[14].centroid);
  assert.equal(A.validateAtlas(wrongNormal).valid, false);
  const reversed = JSON.parse(JSON.stringify(atlas));
  reversed.faces[0].vertexIds.reverse();
  assert.equal(A.validateAtlas(reversed).valid, false);
  const broken = JSON.parse(JSON.stringify(atlas));
  broken.faces[0].vertexIds.pop();
  assert.equal(A.validateAtlas(broken).valid, false);
});

test('radial projection preserves direction and exact plane incidence across faces', () => {
  const g = plane4([1, -2, 1, 0]);
  const faceIds = new Set();
  for (let w = -20; w <= 20; w++) {
    const s = unit(direction4([1, 0, -1, w]));
    const result = A.radialMap(atlas, s);
    vec(unit(result.point), s);
    close(dot(g, result.point), 0);
    assert.ok(result.faceIds.length >= 1);
    result.faceIds.forEach(id => faceIds.add(id));
    close(Math.max(...atlas.faces.map(f => dot(f.normal, result.point))), 1);
  }
  assert.ok(faceIds.size >= 4);
});

test('radial map is continuous through shared face boundaries', () => {
  for (const edge of atlas.edges) {
    const s = unit(add(edge.vertices[0], edge.vertices[1]));
    const projected = A.radialMap(atlas, s);
    assert.equal(projected.faceIds.length, 2);
    assert.deepEqual(new Set(projected.faceIds), new Set(edge.faceIds));
    const f0 = atlas.faces.find(f => f.id === edge.faceIds[0]);
    const f1 = atlas.faces.find(f => f.id === edge.faceIds[1]);
    const a = scale(s, f0.planeOffset / dot(f0.normal, s));
    const b = scale(s, f1.planeOffset / dot(f1.normal, s));
    vec(a, b);
  }
});

test('orthographic picking recovers arbitrary face point rather than face center', () => {
  const picked = A.pickOrthographic(atlas, I, 0.17, 0.08);
  assert.ok(picked);
  vec(picked.point, [0.17, 0.08, 1]);
  vec(picked.direction, unit([0.17, 0.08, 1]));
  assert.ok(norm(sub(picked.direction, atlas.faces[0].normal)) > 0.1);
  assert.equal(A.pickOrthographic(atlas, I, 2, 2), null);
  assert.equal(A.pickOrthographic(atlas, I, NaN, 0), null);
});

test('rotated-camera picking and radial inverse agree for arbitrary visible surface points', () => {
  const camera = rotation([2, -1, 3], 0.79);
  let tested = 0;
  for (const f of atlas.faces) {
    if (mv(camera, f.normal)[2] < 0.05) continue;
    const p = add(scale(f.projectionCenter, 0.73), scale(f.vertices[0], 0.27));
    const pv = mv(camera, p), result = A.pickOrthographic(atlas, camera, pv[0], pv[1]);
    assert.ok(result);
    vec(result.point, p);
    vec(A.radialMap(atlas, result.direction).point, p);
    tested++;
  }
  assert.ok(tested > 8);
});

test('centerline slicing exports true coplanar straight segments with continuous endpoints', () => {
  const bands = [{ id: 'basal', gHat: unit(plane4([0, 0, 0, 2])) }, { id: 'pyramid', gHat: unit(plane4([1, 0, -1, 1])) }];
  const segments = A.centrelineSegments(atlas, bands);
  assert.ok(segments.length > 10);
  for (const segment of segments) {
    const face = atlas.faces.find(f => f.id === segment.faceId), g = bands.find(b => b.id === segment.bandId).gHat;
    for (const p of [segment.from, segment.to]) {
      close(dot(g, p), 0);
      close(dot(face.normal, p), 1);
      assert.ok(segments.some(other => other !== segment && other.bandId === segment.bandId && [other.from, other.to].some(q => norm(sub(p, q)) < 1e-7)), 'each segment endpoint meets another facet segment');
      vec(A.radialMap(atlas, unit(p)).point, p);
    }
  }
});

function checkRadialArc(pieces, segment) {
  assert.ok(pieces.length);
  vec(pieces[0].from, A.radialMap(atlas, segment.from).point);
  vec(pieces.at(-1).to, A.radialMap(atlas, segment.to).point);
  close(pieces[0].startAngle, 0);
  close(pieces.at(-1).endAngle, Math.abs(segment.signedAngle));
  let sum = 0;
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i], face = atlas.faces.find(f => f.id === p.faceId);
    assert.ok(p.endAngle > p.startAngle);
    sum += p.endAngle - p.startAngle;
    for (const endpoint of [p.from, p.to]) {
      close(dot(face.normal, endpoint), 1);
      close(dot(segment.axisC, endpoint), 0);
    }
    for (const f of [0.1, 0.5, 0.9]) {
      const progress = p.startAngle + f * (p.endAngle - p.startAngle);
      const ray = mv(rotation(segment.axisC, Math.sign(segment.signedAngle) * progress), segment.from);
      const actual = A.radialMap(atlas, ray).point;
      close(dot(face.normal, actual), 1);
      close(norm(cross(sub(actual, p.from), sub(p.to, p.from))), 0);
    }
    if (i) {
      assert.equal(pieces[i - 1].to, p.from, 'the same boundary endpoint object is shared');
      close(pieces[i - 1].endAngle, p.startAngle);
    }
  }
  close(sum, Math.abs(segment.signedAngle));
}

test('radial route subdivision reaches exact facet edges instead of cutting chords through the solid', () => {
  const route = C.planDirect([0, 0, 1], direction4([1, 0, -1, 0]));
  const segment = route.segments[0], pieces = A.radialArcSegments(atlas, segment);
  assert.ok(pieces.length >= 3);
  checkRadialArc(pieces, segment);
  for (let i = 1; i < pieces.length; i++) assert.ok(A.radialMap(atlas, unit(pieces[i].from)).faceIds.length >= 2);
});

test('radial route subdivision preserves signed reverse travel and arcs longer than pi', () => {
  const from = unit([1, 0.3, 0.5]), axisC = unit(cross(from, [0, 0, 1]));
  for (const signedAngle of [1.65 * Math.PI, -1.65 * Math.PI]) {
    const to = mv(rotation(axisC, signedAngle), from), segment = { from, to, axisC, signedAngle };
    const pieces = A.radialArcSegments(atlas, segment);
    assert.ok(pieces.length >= 7);
    checkRadialArc(pieces, segment);
    const reverse = { from: to, to: from, axisC, signedAngle: -signedAngle };
    const reversedPieces = A.radialArcSegments(atlas, reverse);
    checkRadialArc(reversedPieces, reverse);
    assert.equal(reversedPieces.length, pieces.length);
    reversedPieces.forEach((p, i) => {
      vec(p.from, pieces[pieces.length - 1 - i].to);
      vec(p.to, pieces[pieces.length - 1 - i].from);
    });
  }
});

test('radial arc handles a complete turn, one facet, edge endpoints and zero length', () => {
  const from = unit([1, 0.3, 0.5]), axisC = unit(cross(from, [0, 0, 1]));
  for (const signedAngle of [2 * Math.PI, -2 * Math.PI]) {
    const segment = { from, to: from, axisC, signedAngle };
    checkRadialArc(A.radialArcSegments(atlas, segment), segment);
  }
  const small = C.planDirect([0, 0, 1], [0.05, 0.02, 1]).segments[0];
  assert.equal(A.radialArcSegments(atlas, small).length, 1);
  checkRadialArc(A.radialArcSegments(atlas, small), small);
  const onEdge = unit(add(atlas.edges[0].vertices[0], atlas.edges[0].vertices[1]));
  const ending = C.planDirect([0, 0, 1], onEdge).segments[0];
  checkRadialArc(A.radialArcSegments(atlas, ending), ending);
  assert.deepEqual(A.radialArcSegments(atlas, { from, to: from, signedAngle: 0, axisC: null }), []);
  assert.throws(() => A.radialArcSegments(atlas, { from, to: [0, 0, 1], signedAngle: 0, axisC: null }));
  assert.throws(() => A.radialArcSegments(atlas, { from, to: from, signedAngle: 0.5, axisC }));
});

test('reference carrier remains fixed while explicit rebuild uses a new c/a', () => {
  for (const ca of [1.4, 1.95]) {
    const rebuilt = A.buildHCPAtlas(ca);
    assert.equal(rebuilt.validation.valid, true);
    close(rebuilt.referenceMetric.ca, ca);
    assert.ok(norm(sub(rebuilt.faces[14].normal, atlas.faces[14].normal)) > 0.01);
  }
  close(atlas.referenceMetric.ca, IDEAL_CA);
  assert.throws(() => A.buildHCPAtlas(0));
  assert.throws(() => A.buildHCPAtlas(Infinity));
});

test('atlas export includes face coordinates, adjacency, projection centers and band segments', () => {
  const exported = JSON.parse(JSON.stringify(A.exportAtlas(atlas, [{ id: 'basal', gHat: [0, 0, 1] }])));
  assert.equal(exported.schema, 'kikuchi-atlas-export-v1');
  assert.equal(exported.validation.valid, true);
  assert.equal(exported.faces.length, 26);
  assert.ok(exported.centrelineSegments.length > 0);
  assert.ok(exported.faces.every(f => f.vertices.length >= 4 && f.adjacentFaceIds.length >= 4 && f.projectionCenter.length === 3));
  assert.match(exported.description, /not a validated printable unfolding/);
});

test('FCC/HCP relationship is a proper rotation satisfying both chosen alignments', () => {
  for (const ca of [1.4, IDEAL_CA, 1.95]) {
    const mapping = A.comparisonMapping(ca);
    close(mapping.determinant, 1);
    mat(mm(mapping.M, transpose(mapping.M)), I);
    vec(mv(mapping.M, unit([1, 1, 1])), [0, 0, 1]);
    vec(mv(mapping.M, unit([1, -1, 0])), unit(direction4([1, 1, -2, 0], ca)));
    assert.deepEqual(mapping.stacking, { FCC: 'ABC', HCP: 'AB' });
  }
});

test('locked comparison orientation uses the inverse mapping and shared view rotation', () => {
  const RF = rotation([3, -1, 2], 0.67);
  const RH = A.comparisonOrientation(RF);
  const mapping = A.comparisonMapping();
  for (const vF of [[1, 2, 3], [1, 1, 1], [1, -1, 0], [-2, 4, 1]]) {
    vec(mv(RF, vF), mv(RH, mv(mapping.M, vF)));
  }
  const sync = rotation([1, 3, -2], -0.31);
  mat(A.comparisonOrientation(mm(sync, RF)), mm(sync, RH));
  assert.ok(norm(sub(mv(mm(RF, mapping.M), [0, 0, 1]), mv(RF, [1 / Math.sqrt(3), 1 / Math.sqrt(3), 1 / Math.sqrt(3)]))) > 0.1,
    'using M instead of its transpose would violate the alignment');
});
