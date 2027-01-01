/* Geometry for the teaching controls. All coordinates remain in crystal space
 * until the current viewer rotation is applied. No texture or DOM dependency. */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  if (node)
    module.exports = factory(require('./core.js'), require('./crystal-structure.js'), require('./atlas.js'));
  else root.KikuchiSpatial = factory(root.KikuchiCore, root.KikuchiStructure, root.KikuchiAtlas);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (C, S, A) {
  'use strict';
  const { dot, sub, norm, mv, mm, transpose, scale, rotation } = C;

  // Screen-space axis and positive rotation. Search once per press. The
  // smallest true depth gap bounds the projected spacing Δz * sin(angle).
  function peekPose(scene, selection, pixelsPerUnit, radius) {
    const column = S.columnView(scene, selection);
    if (!column?.coincident || column.atoms.length < 2 || !(pixelsPerUnit > 0)) return null;
    const points = column.atoms.map((a) => a.view).sort((a, b) => b[2] - a[2]);
    const gap = Math.min(...points.slice(1).map((p, i) => norm(sub(points[i], p))));
    const angle = C.clamp(
      Math.asin(Math.min(1, (2 * radius + 11) / (pixelsPerUnit * gap))),
      (16 * Math.PI) / 180,
      (28 * Math.PI) / 180
    );
    const others = scene.atoms.filter((a) => !selection.ids.includes(a.id));
    let best = null;
    for (let k = 0; k < 12; k++) {
      const t = (k * Math.PI) / 6,
        axis = [-Math.cos(t), Math.sin(t), 0];
      const R = rotation(axis, angle);
      const rest = others.map((a) => mv(R, a.view));
      let clearance = 3 * radius;
      for (const p of points) {
        const [x, y] = mv(R, p);
        for (const b of rest) clearance = Math.min(clearance, pixelsPerUnit * Math.hypot(x - b[0], y - b[1]));
      }
      if (!best || clearance > best.clearance + 0.1) best = { axis, angle, clearance };
    }
    return best;
  }

  // Use one physical origin on A and a common nearest-neighbour spacing.
  // M takes FCC coordinates to HCP. Never rotate either crop for legibility.
  let stackCache;
  function closePackedLayers(ca = C.IDEAL_CA) {
    if (stackCache?.ca === ca) return stackCache;
    const { M } = A.comparisonMapping(ca);
    const result = { ca };
    for (const crystal of ['FCC', 'HCP']) {
      const fcc = crystal === 'FCC';
      const planes = [[], [], []];
      const step = fcc ? Math.sqrt(2 / 3) : ca / 2;
      const atoms = S.periodicAtoms(crystal, [-3, -3, -3], [3, 3, 3], ca);
      for (const atom of atoms) {
        const p = fcc ? scale(mv(M, atom.position), Math.SQRT2) : atom.position;
        const i = Math.round(p[2] / step);
        if (i < 0 || i > 2 || Math.abs(p[2] - i * step) > S.POINT_EPS || Math.hypot(p[0], p[1]) > 1.83)
          continue;
        planes[i].push(p);
      }
      result[crystal] = planes;
    }
    stackCache = result;
    return result;
  }

  function layerProjection(scene, layer) {
    if (
      !A ||
      !scene.comparison?.active ||
      !['normal', 'dense'].includes(scene.comparison.pairId) ||
      ![1, 2, 3].includes(layer)
    )
      return null;
    const { M, directionH } = A.comparisonMapping(scene.ca);
    const R = scene.crystal === 'FCC' ? mm(scene.R, transpose(M)) : scene.R;
    const side = scene.comparison.pairId === 'dense';
    const expected = side ? directionH : C.Z;
    if (!['FCC', 'HCP'].includes(scene.crystal) || norm(sub(mv(R, expected), C.Z)) > S.ALIGN_EPS) return null;
    const planes = closePackedLayers(scene.ca);
    const project = (p) => mv(R, sub(p, [0, 0, scene.ca / 2]));
    const result = { side, layer };
    for (const model of ['FCC', 'HCP']) {
      result[model] = [planes[model][0], planes[model][layer - 1]].map((row) =>
        S.projectedColumns(row.map((p) => ({ view: project(p) }))).map((col) => col.view)
      );
    }
    return result;
  }
  // The Strict PDF legend names the *allowed orders*, e.g. FCC {220}.
  // Read the complete shipped legend, not the core's shorter default list.
  // Only this low-index print format uses one digit per cubic index.
  function bandMap(atlas, crystal = 'HCP') {
    const legend = atlas?.legends?.[crystal];
    if (!legend || !A) return null;
    const families = crystal === 'HCP' ? legend : legend.map((line) => {
      if (!/^\{[0-3]{3}\}$/.test(line.label)) throw new Error('Invalid Strict family ' + line.label);
      return { ...line, id: line.label, indices: Array.from(line.label.slice(1, -1), Number), category: 'cubic' };
    });
    const bands = C.buildBands(crystal, atlas.cOverA, undefined, families).map((b) => {
      const family = families.find((f) => f.id === b.familyId);
      return {
        id: b.id,
        crystal,
        family: family.label,
        indices: b.fullIndices,
        gHat: b.gHat,
        reflection: b.representativeAllowedReflection.fullIndices,
        color: family.color,
        dashed: !!family.dash,
        category: family.category,
        segments: [],
      };
    });
    const pieces = A.centrelineSegments(atlas, bands);
    const byFace = atlas.faces.map(() => []);
    for (const piece of pieces) {
      const band = bands.find((b) => b.id === piece.bandId);
      band.segments.push(piece);
      byFace[piece.faceId].push(piece);
    }
    return { crystal, bands, byFace };
  }

  // Pick only segments of the hit front facet. Ignore ambiguous crossings:
  // neither label centres nor a nearby different family should steal face taps.
  function pickBand(pieces, project, point, tolerance) {
    const hits = [];
    for (const { from, to, bandId } of pieces) {
      const a = project(from),
        v = sub(project(to), a),
        w = sub(point, a);
      if (dot(v, v) < 1) continue;
      const t = C.clamp(dot(w, v) / dot(v, v), 0, 1);
      const d = norm(sub(w, scale(v, t)));
      if (d <= tolerance) hits.push({ d, bandId });
    }
    hits.sort((a, b) => a.d - b.d);
    if (!hits.length || (hits[1] && hits[1].d - hits[0].d < 1.6)) return null;
    return hits[0].bandId;
  }

  // g·r=m fixes one actual geometric member, independent of the camera.
  // The allowed reflection representing this line can have a higher order.
  function bandPlane(scene, band) {
    if (!band || scene.crystal !== band.crystal) return null;
    const { indices } = band;
    const g = C.plane(scene.crystal, indices, scene.ca);
    const offset = Math.round(dot(g, scene.geometry.center));
    const polygon = S.planeSection(scene.geometry, g, offset);
    if (polygon.length < 3) return null;
    return {
      indices,
      g,
      offset,
      polygon,
      normal: C.unit(g),
      view: polygon.map((p) => mv(scene.R, sub(p, scene.geometry.center))),
    };
  }
  return { peekPose, closePackedLayers, layerProjection, bandMap, pickBand, bandPlane };
});
