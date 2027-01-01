/* Kikuchi Navigator: tangent atlas geometry and the explicit FCC/HCP relationship.
 * Matrices are row arrays acting on column vectors. Atlas coordinates are in C.
 * This carrier is a teaching partition, not a unit cell or a printable unfolding.
 */
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./core.js') : root.KikuchiCore);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KikuchiAtlas = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function (C) {
  'use strict';
  const { dot, cross, unit, add, sub, scale, norm, mv, mm, transpose, rotation, direction4, plane4, IDEAL_CA, determinant } = C;
  const GEOMETRY_EPS = 1e-8;
  const POINT_EPS = 1e-7;
  const finitePositive = v => Number.isFinite(v) && v > 0;
  const edgeKey = (a, b) => a < b ? `${a}:${b}` : `${b}:${a}`;
  const columns = (x, y, z) => [[x[0], y[0], z[0]], [x[1], y[1], z[1]], [x[2], y[2], z[2]]];

  /** Exact 60-degree rotation about +c in the redundant direct hexagonal basis. */
  function rotateDirection60(d) { return [-d[1], -d[2], -d[0], d[3]].map(x => x || 0); }

  function referenceDirections() {
    const result = [[0, 0, 0, 1], [0, 0, 0, -1]];
    for (const seed of [[1, 1, -2, 0], [1, 0, -1, 0], [1, 0, -1, 1], [1, 0, -1, -1]]) {
      let d = seed;
      for (let k = 0; k < 6; k++) {
        result.push(d);
        d = rotateDirection60(d);
      }
    }
    return result;
  }

  /** Actual area centroid of a convex polygon, distinct from its vertex mean. */
  function polygonCentroid(vertices, n) {
    let weighted = [0, 0, 0], area2 = 0;
    const a = vertices[0];
    for (let i = 1; i + 1 < vertices.length; i++) {
      const b = vertices[i], c = vertices[i + 1];
      const weight = dot(n, cross(sub(b, a), sub(c, a)));
      weighted = add(weighted, scale(add(add(a, b), c), weight / 3));
      area2 += weight;
    }
    if (!(area2 > GEOMETRY_EPS)) throw new Error('Degenerate atlas face');
    return scale(weighted, 1 / area2);
  }

  /** Construct intersection n_j . x <= 1; no coordinates are loaded from fixtures. */
  function buildHCPAtlas(ca = IDEAL_CA) {
    if (!finitePositive(ca)) throw new RangeError('Atlas c/a must be finite and positive');
    const directions = referenceDirections();
    const normals = directions.map(d => unit(direction4(d, ca)));
    const vertices = [];
    for (let i = 0; i < normals.length - 2; i++) for (let j = i + 1; j < normals.length - 1; j++) for (let k = j + 1; k < normals.length; k++) {
      const a = normals[i], b = normals[j], c = normals[k];
      const det = dot(a, cross(b, c));
      if (Math.abs(det) < 1e-10) continue;
      const p = scale(add(add(cross(b, c), cross(c, a)), cross(a, b)), 1 / det);
      if (normals.some(n => dot(n, p) > 1 + GEOMETRY_EPS)) continue;
      if (!vertices.some(v => norm(sub(v, p)) < POINT_EPS)) vertices.push(p);
    }
    const referenceMetric = { a: 1, ca };
    const faces = normals.map((n, j) => {
      const ids = vertices.flatMap((p, i) => Math.abs(dot(n, p) - 1) < POINT_EPS ? [i] : []);
      if (ids.length < 3) throw new Error(`Atlas face ${j} is degenerate at c/a=${ca}`);
      const vertexMean = scale(ids.reduce((sum, i) => add(sum, vertices[i]), [0, 0, 0]), 1 / ids.length);
      const u = unit(sub(vertices[ids[0]], vertexMean)), v = cross(n, u);
      ids.sort((a, b) => Math.atan2(dot(sub(vertices[a], vertexMean), v), dot(sub(vertices[a], vertexMean), u)) - Math.atan2(dot(sub(vertices[b], vertexMean), v), dot(sub(vertices[b], vertexMean), u)));
      const polygon = ids.map(i => vertices[i]);
      return { id: `hcp-face-${j}`, normal: n, planeOffset: 1, projectionCenter: n.slice(),
        vertexIds: ids, vertices: polygon, vertexMean, centroid: polygonCentroid(polygon, n),
        referenceDirection: directions[j].slice(), referenceMetric: { ...referenceMetric }, adjacentFaceIds: [] };
    });
    const edgeMap = new Map();
    for (const face of faces) for (let i = 0; i < face.vertexIds.length; i++) {
      const a = face.vertexIds[i], b = face.vertexIds[(i + 1) % face.vertexIds.length];
      const key = edgeKey(a, b);
      if (!edgeMap.has(key)) edgeMap.set(key, { id: `edge-${key}`, vertexIds: [Math.min(a, b), Math.max(a, b)], faceIds: [] });
      edgeMap.get(key).faceIds.push(face.id);
    }
    const edges = [...edgeMap.values()].sort((a, b) => a.vertexIds[0] - b.vertexIds[0] || a.vertexIds[1] - b.vertexIds[1]);
    for (const edge of edges) {
      edge.vertices = edge.vertexIds.map(i => vertices[i]);
      for (const faceId of edge.faceIds) {
        const face = faces.find(f => f.id === faceId);
        face.adjacentFaceIds.push(...edge.faceIds.filter(id => id !== faceId));
      }
    }
    faces.forEach(f => { f.adjacentFaceIds = [...new Set(f.adjacentFaceIds)].sort(); });
    const maxChartRadiusDeg = Math.max(...vertices.map(v => Math.acos(Math.min(1, 1 / norm(v))))) * 180 / Math.PI;
    const atlas = { schema: 'kikuchi-hcp-atlas-v1', crystal: 'HCP', referenceMetric, normals, vertices, faces, edges, maxChartRadiusDeg };
    atlas.validation = validateAtlas(atlas);
    if (!atlas.validation.valid) throw new Error(`Invalid HCP atlas: ${atlas.validation.errors.join('; ')}`);
    return atlas;
  }

  /** Validate independent geometric/topological constraints at the carrier scale. */
  function validateAtlas(atlas, tolerance = POINT_EPS) {
    const errors = [], { vertices, faces, edges } = atlas;
    let maxPlaneResidual = 0, maxContainmentExcess = 0;
    const incidence = new Map();
    for (let i = 0; i < vertices.length; i++) {
      if (vertices[i].length !== 3 || !vertices[i].every(Number.isFinite)) errors.push(`nonfinite vertex ${i}`);
      for (let j = 0; j < i; j++) if (norm(sub(vertices[i], vertices[j])) < tolerance) errors.push(`duplicate vertices ${i}/${j}`);
    }
    const distribution = {};
    for (const face of faces) {
      distribution[face.vertexIds.length] = (distribution[face.vertexIds.length] || 0) + 1;
      if (face.vertexIds.length < 3 || new Set(face.vertexIds).size !== face.vertexIds.length) errors.push(`${face.id}: degenerate polygon`);
      if (Math.abs(norm(face.normal) - 1) > tolerance) errors.push(`${face.id}: nonunit normal`);
      if (!(face.planeOffset > tolerance)) errors.push(`${face.id}: origin not strictly inside`);
      if (norm(sub(face.projectionCenter, scale(face.normal, face.planeOffset))) > tolerance) errors.push(`${face.id}: wrong projection center`);
      const polygon = face.vertexIds.map(i => vertices[i]);
      for (let i = 0; i < polygon.length; i++) {
        maxPlaneResidual = Math.max(maxPlaneResidual, Math.abs(dot(face.normal, polygon[i]) - face.planeOffset));
        const a = polygon[i], b = polygon[(i + 1) % polygon.length], c = polygon[(i + 2) % polygon.length];
        if (norm(sub(b, a)) < tolerance) errors.push(`${face.id}: zero length edge`);
        if (dot(face.normal, cross(sub(b, a), sub(c, b))) <= tolerance * tolerance) errors.push(`${face.id}: nonconvex or reversed winding`);
        const key = edgeKey(face.vertexIds[i], face.vertexIds[(i + 1) % polygon.length]);
        incidence.set(key, (incidence.get(key) || 0) + 1);
      }
      for (const p of vertices) maxContainmentExcess = Math.max(maxContainmentExcess, dot(face.normal, p) - face.planeOffset);
    }
    if (maxPlaneResidual > tolerance) errors.push('face vertices are not coplanar');
    if (maxContainmentExcess > tolerance) errors.push('vertices lie outside halfspaces');
    if ([...incidence.values()].some(count => count !== 2)) errors.push('edges must belong to exactly two faces');
    if (incidence.size !== edges.length || edges.some(e => e.faceIds.length !== 2)) errors.push('edge metadata disagrees with faces');
    const euler = vertices.length - edges.length + faces.length;
    if (euler !== 2) errors.push(`Euler characteristic is ${euler}`);
    return { valid: !errors.length, errors, counts: { F: faces.length, V: vertices.length, E: edges.length }, faceSizeDistribution: distribution, euler, maxPlaneResidual, maxContainmentExcess, tolerance };
  }

  function radialMap(atlas, direction) {
    const s = unit(direction);
    let rho = Infinity;
    for (const f of atlas.faces) {
      const d = dot(f.normal, s);
      if (d > 0) rho = Math.min(rho, f.planeOffset / d);
    }
    if (!Number.isFinite(rho)) throw new Error('Unbounded atlas in this direction');
    const point = scale(s, rho);
    return { point, direction: s, rho, faceIds: atlas.faces.filter(f => Math.abs(dot(f.normal, point) - f.planeOffset) < POINT_EPS).map(f => f.id) };
  }

  /** Coordinates x/y are view Cartesian, with mathematical +Y up (not canvas pixels).
   * The orthographic camera looks toward -Z. Return the nearest surface, never a face centroid.
   */
  function pickOrthographic(atlas, cameraOrbit, x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    let lower = -Infinity, upper = Infinity, faceId = null;
    for (const face of atlas.faces) {
      const n = mv(cameraOrbit, face.normal), residual = face.planeOffset - n[0] * x - n[1] * y;
      if (Math.abs(n[2]) < 1e-12) { if (residual < -GEOMETRY_EPS) return null; }
      else if (n[2] > 0 && residual / n[2] < upper) { upper = residual / n[2]; faceId = face.id; }
      else if (n[2] < 0) lower = Math.max(lower, residual / n[2]);
    }
    if (!Number.isFinite(upper) || upper < lower - GEOMETRY_EPS) return null;
    const point = mv(transpose(cameraOrbit), [x, y, upper]);
    return { point, direction: unit(point), faceId, viewPoint: [x, y, upper] };
  }

  /** Slice each actual facet by the same crystal-space central plane g . x = 0. */
  function centrelineSegments(atlas, bands) {
    const segments = [];
    for (const band of bands) {
      const g = unit(band.gHat || band.normal || band.g);
      for (const face of atlas.faces) {
        const intersections = [];
        const insert = p => { if (!intersections.some(q => norm(sub(p, q)) < POINT_EPS)) intersections.push(p); };
        for (let i = 0; i < face.vertices.length; i++) {
          const a = face.vertices[i], b = face.vertices[(i + 1) % face.vertices.length];
          const da = dot(g, a), db = dot(g, b);
          if (Math.abs(da) < GEOMETRY_EPS) insert(a.slice());
          if (Math.abs(db) < GEOMETRY_EPS) insert(b.slice());
          if (da * db < 0) insert(add(a, scale(sub(b, a), da / (da - db))));
        }
        if (intersections.length < 2) continue;
        let pair = null, distance = POINT_EPS;
        for (let i = 0; i < intersections.length; i++) for (let j = i + 1; j < intersections.length; j++) {
          const d = norm(sub(intersections[i], intersections[j]));
          if (d > distance) { distance = d; pair = [intersections[i], intersections[j]]; }
        }
        if (pair) segments.push({ bandId: band.id, faceId: face.id, from: pair[0], to: pair[1], gHat: g });
      }
    }
    return segments;
  }

  /** Split a signed great-circle route exactly at carrier facet boundaries.
   * Surface endpoints are shared objects across intervals; startAngle/endAngle
   * are nonnegative travelled angular distances, even for negative rotation.
   * This covers explicit arcs up to one full turn, including arcs longer than pi.
   */
  function radialArcSegments(atlas, routeSegment) {
    const from = unit(routeSegment.from), to = unit(routeSegment.to);
    const signedAngle = routeSegment.signedAngle;
    if (!Number.isFinite(signedAngle) || Math.abs(signedAngle) > 2 * Math.PI + 1e-10) throw new RangeError('Atlas arc angle must be finite and at most one full turn');
    const total = Math.abs(signedAngle), sign = signedAngle < 0 ? -1 : 1;
    if (total < 1e-12) {
      if (norm(sub(from, to)) > 1e-9) throw new Error('Zero arc endpoints must coincide');
      return [];
    }
    const axis = unit(routeSegment.axisC);
    if (Math.abs(dot(axis, from)) > 1e-9 || Math.abs(dot(axis, to)) > 1e-9) throw new Error('Route endpoints must lie on its great circle');
    if (norm(sub(mv(rotation(axis, signedAngle), from), to)) > 1e-8) throw new Error('Route endpoint disagrees with its signed angle');
    const first = radialMap(atlas, from).point, last = radialMap(atlas, to).point;
    const candidates = [{ distance: 0, point: first }, { distance: total, point: last }];
    for (const piece of centrelineSegments(atlas, [{ id: 'route-plane', gHat: axis }])) for (const point of [piece.from, piece.to]) {
      const ray = unit(point);
      let distance = sign * Math.atan2(dot(axis, cross(from, ray)), dot(from, ray));
      if (Math.abs(distance) < 1e-10) distance = 0;
      if (distance < 0) distance += 2 * Math.PI;
      // Exact route endpoints take priority over nearly identical slice endpoints.
      if (distance <= 1e-10 || distance >= total - 1e-10) continue;
      if (distance < total && !candidates.some(p => Math.abs(p.distance - distance) < 1e-10)) candidates.push({ distance, point });
    }
    candidates.sort((a, b) => a.distance - b.distance);
    const result = [];
    for (let i = 0; i + 1 < candidates.length; i++) {
      const a = candidates[i], b = candidates[i + 1];
      const middle = unit(mv(rotation(axis, sign * (a.distance + b.distance) / 2), from));
      const hit = radialMap(atlas, middle);
      const faceId = hit.faceIds[0];
      if (!faceId) throw new Error('Atlas arc has no containing facet');
      result.push({ from: a.point, to: b.point, faceId, startAngle: a.distance, endAngle: b.distance });
    }
    return result;
  }

  function exportAtlas(atlas, bands = []) {
    return { schema: 'kikuchi-atlas-export-v1', description: 'Crystal-space tangent carrier geometry; not a validated printable unfolding.',
      coordinates: 'Orthogonal crystal Cartesian; relative a=1; each facet n·x=1; inverse radial direction=normalize(x).',
      referenceMetric: atlas.referenceMetric, vertices: atlas.vertices, faces: atlas.faces, edges: atlas.edges,
      validation: validateAtlas(atlas), centrelineSegments: centrelineSegments(atlas, bands) };
  }

  /** Chosen OR: (111)F || (0001)H and [1 -1 0]F || [1 1 -2 0]H.
   * The HCP (0001) is a geometric plane; its first allowed basal reflection is 0002.
   */
  function comparisonMapping(ca = IDEAL_CA) {
    const zF = unit([1, 1, 1]), xF = unit([1, -1, 0]), yF = unit(cross(zF, xF));
    const zH = unit(plane4([0, 0, 0, 1], ca)), xH = unit(direction4([1, 1, -2, 0], ca)), yH = unit(cross(zH, xH));
    const CF = columns(xF, yF, zF), CH = columns(xH, yH, zH), M = mm(CH, transpose(CF));
    return { M, CF, CH, determinant: determinant(M), relation: '(111)FCC || (0001)HCP; [1 -1 0]FCC || [1 1 -2 0]HCP',
      stacking: { FCC: 'ABC', HCP: 'AB' }, normalF: zF, normalH: zH, directionF: xF, directionH: xH };
  }

  function comparisonOrientation(RF, ca = IDEAL_CA) { return mm(RF, transpose(comparisonMapping(ca).M)); }

  // One *specified* teaching variant. Columns of each basis are the signed
  // in-plane direction, n × d and the reciprocal plane normal. Mapped axes
  // agree in the lab, not necessarily in their numerical Miller indices.
  // FCC ↔ HCP uses the original comparisonMapping. The BCC basis completes
  // the triangle with one K–S and one Burgers variant (sources in README).
  const correspondence = {
    FCC: { plane: [1,1,1], normal: [1,1,1], dense: [1,-1,0] },
    BCC: { plane: [1,1,0], normal: [1,1,0], dense: [1,-1,1] },
    HCP: { plane: [0,0,0,1], normal: [0,0,0,1], dense: [1,1,-2,0] },
  };
  function alignedFrames(ca = IDEAL_CA) {
    const { CF: FCC, CH: HCP } = comparisonMapping(ca);
    const z = unit(C.plane('BCC', correspondence.BCC.plane));
    const x = unit(C.direction('BCC', correspondence.BCC.dense));
    return { FCC, BCC: columns(x, unit(cross(z,x)), z), HCP };
  }
  // Maps a Cartesian vector in the source crystal to the parallel vector in
  // the target. For change of camera coordinates call with (target, source).
  function relativeFrame(from, to, ca = IDEAL_CA) {
    const frames = alignedFrames(ca);
    return mm(frames[to], transpose(frames[from]));
  }
  function frameQuaternion(m) {
    // All six ordered transforms for this fixed variant have nonzero w.
    const w = Math.sqrt(1 + m[0][0] + m[1][1] + m[2][2]) / 2;
    if (!(w > 1e-8)) throw Error('Unsupported orientation relationship');
    return [(m[2][1]-m[1][2])/(4*w), (m[0][2]-m[2][0])/(4*w), (m[1][0]-m[0][1])/(4*w), w];
  }
  function parallelDirection(from, to, indices, catalog, ca = IDEAL_CA) {
    const axis = mv(relativeFrame(from, to, ca), unit(C.direction(from, indices, ca)));
    return catalog.find(item => norm(sub(axis, unit(C.direction(to, item, ca)))) < GEOMETRY_EPS) || null;
  }
  function parallelBand(from, to, indices, bands, ca = IDEAL_CA) {
    // Unlike a signed viewing direction, one centreline represents both ±g.
    const n = mv(relativeFrame(from, to, ca), unit(C.plane(from, indices, ca)));
    return bands.find(b => b.crystal === to && norm(cross(n,b.gHat)) < GEOMETRY_EPS) || null;
  }

  return { GEOMETRY_EPS, POINT_EPS, rotateDirection60, referenceDirections, buildHCPAtlas, validateAtlas,
    radialMap, pickOrthographic, centrelineSegments, radialArcSegments, exportAtlas, comparisonMapping, comparisonOrientation,
    correspondence, alignedFrames, relativeFrame, frameQuaternion, parallelDirection, parallelBand };
}));
