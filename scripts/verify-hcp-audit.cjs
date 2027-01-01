// Treat the shipped viewer data, image coordinates and decoded pixels as inputs.
// The oracles below do not import the geometry generator or science modules.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const geometry = require('../assets/hcp/geometry.json');
const labels = require('../assets/hcp/labels.json');
const root = path.resolve(__dirname, '..');
const window = { KIKUCHI_LITE: { sets: {} } };
vm.runInNewContext(fs.readFileSync(path.join(root, 'model-hcp.js'), 'utf8'), { window });
const model = JSON.parse(JSON.stringify(window.KIKUCHI_HCP));
const pack = window.KIKUCHI_LITE.sets.HCP_original;
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const unit = (v) => v.map((n) => n / Math.hypot(...v));
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-9, x + ' != ' + y);
const vector = (a, b) => a.forEach((v, i) => close(v, b[i]));
const ca = Math.sqrt(8 / 3);
const key = (p) => p.map((n) => Math.round(n * 1e8)).join(',');
const label = (v) => '[' + v.map((n) => (n < 0 ? -n + '\u0305' : n)).join('') + ']';

// Explicit three basal axes 120° apart and an independent axial component.
function direct([u, v, t, w]) {
  assert.equal(u + v + t, 0);
  return unit([u - (v + t) / 2, (Math.sqrt(3) * (v - t)) / 2, ca * w]);
}

// Use the actual imagePolygon/vertices pairs. Three barycentric weights map
// a pixel to a physical point without assuming a specific texture orientation.
function unproject(face, p) {
  const [a, b, c] = face.imagePolygon;
  const area = (x, y, z) => (y[0] - x[0]) * (z[1] - x[1]) - (y[1] - x[1]) * (z[0] - x[0]);
  const weights = [area(p, b, c), area(a, p, c), area(a, b, p)].map((v) => v / area(a, b, c));
  return [0, 1, 2].map((j) =>
    dot(
      weights,
      face.vertices.map((q) => q[j])
    )
  );
}

test('HCP shipped reflections obey the hexagonal metric, exact phase rule and six selected orbits', () => {
  close(model.cOverA, ca);
  const families = new Map([
    ['0,2', '0,0,0,2'],
    ['1,0', '1,0,-1,0'],
    ['3,0', '1,1,-2,0'],
    ['1,1', '1,0,-1,1'],
    ['1,2', '1,0,-1,2'],
    ['3,2', '1,1,-2,2'],
  ]);
  assert.deepEqual(new Set(model.legends.HCP.map((l) => l.id)), new Set(families.values()));
  const expected = new Set(),
    actual = new Set();
  for (let h = -2; h <= 2; h++)
    for (let k = -2; k <= 2; k++)
      for (let l = -2; l <= 2; l++) {
        if (families.has([h * h + h * k + k * k, Math.abs(l)].join(',')))
          expected.add([h, k, -h - k, l].join(','));
      }
  for (const band of geometry.bands)
    for (const r of band.reflections) {
      const [h, k, i, l] = r.fullIndices;
      const orbit = h * h + h * k + k * k;
      assert.equal(h + k + i, 0);
      assert.equal(band.familyId, families.get([orbit, Math.abs(l)].join(',')));
      assert.ok(!actual.has(r.fullIndices.join(',')));
      actual.add(r.fullIndices.join(','));
      const basalPhaseZero = (h + 2 * k) % 3 === 0;
      const factor = basalPhaseZero ? (l % 2 ? 0 : 4) : l % 2 ? 3 : 1;
      assert.ok(r.allowed && factor > 0);
      close(r.factor, factor);
      close(1 / r.d ** 2, (4 * orbit) / 3 + (l * l) / ca ** 2);
      // Dual pairing on each direct basis vector recovers h, k, i and l.
      const [x, y, z] = r.g;
      vector([x, (-x + Math.sqrt(3) * y) / 2, (-x - Math.sqrt(3) * y) / 2, z * ca], [h, k, i, l]);
      close(Math.abs(dot(unit(r.g), band.gHat)), 1);
    }
  assert.deepEqual(actual, expected);
  assert.equal(actual.size, 50);
});

test('All HCP texture segments form 25 complete great circles, counting shared edges once', () => {
  const circles = new Map(geometry.bands.map((b) => [b.id, new Map()]));
  for (const f of model.faces) {
    const normal = direct(f.hkl);
    vector(normal, f.normal);
    vector(normal, f.direction);
    assert.equal(f.label, label(f.hkl));
    f.imagePolygon.forEach((p, i) => vector(unproject(f, p), f.vertices[i]));
    for (const line of geometry.faces[f.id].lines) {
      const band = geometry.bands.find((b) => b.id === line.bandId);
      const legend = model.legends.HCP.find((l) => l.id === band.familyId);
      assert.equal(line.color, legend.color);
      assert.equal(line.dash, legend.dash);
      const endpoints = line.points.map((p) => unproject(f, p));
      for (const p of endpoints) {
        close(dot(p, normal), 1);
        close(dot(p, band.gHat), 0);
        const distances = model.faces.map((other) => dot(other.normal, p)).sort((a, b) => b - a);
        close(distances[0], 1);
        close(distances[1], 1);
      }
      circles.get(line.bandId).set(endpoints.map(key).sort().join('/'), endpoints);
    }
  }
  assert.equal(circles.size, 25);
  let pieces = 0;
  for (const segments of circles.values()) {
    const degree = new Map();
    let angle = 0;
    for (const [a, b] of segments.values()) {
      for (const p of [a, b]) degree.set(key(p), (degree.get(key(p)) || 0) + 1);
      angle += Math.acos(dot(unit(a), unit(b)));
      pieces++;
    }
    assert.ok([...degree.values()].every((v) => v === 2));
    close(angle, 2 * Math.PI);
  }
  assert.equal(pieces, 240);
});

test('Signed rendered HCP labels lie on exactly the expected zones by the four-index Weiss law', () => {
  const shown = new Set();
  for (const { id, labels: items } of labels)
    for (const item of items) {
      const ray = direct(item.indices);
      vector(unit(unproject(model.faces[id], item.xy)), ray);
      assert.equal(item.label, label(item.indices));
      const incident = geometry.bands.filter(
        (b) => dot(b.representativeAllowedReflection.fullIndices, item.indices) === 0
      );
      assert.equal(incident.length, item.crossings);
      assert.ok(incident.length >= 2);
      shown.add(item.label);
    }
  assert.equal(shown.size, 62);
  for (const p of model.presets) vector(direct(p.indices), p.vector);
  const [x, y, z, w] = model.comparison.quaternionFtoH;
  close(Math.hypot(x, y, z, w), 1);
  // Rotation as v + 2*q_xyz × (q_xyz × v + w*v).
  const cross = ([a, b, c]) => [y * c - z * b, z * a - x * c, x * b - y * a];
  for (const { FCC, HCP } of model.comparison.pairs) {
    const v = unit(FCC.indices);
    vector(v, FCC.vector);
    vector(direct(HCP.indices), HCP.vector);
    vector(
      cross(cross(v).map((s, i) => s + w * v[i])).map((s, i) => v[i] + 2 * s),
      HCP.vector
    );
  }
});

async function pixels(file) {
  const image = await loadImage(path.join(root, file));
  const ctx = createCanvas(image.width, image.height).getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, image.width, image.height);
  ctx.drawImage(image, 0, 0);
  return ctx.getImageData(0, 0, image.width, image.height);
}

test('Decoded HCP textures preserve all segment colors and negative-index bars across both viewers', async () => {
  let lines = 0,
    bars = 0;
  for (const f of model.faces) {
    const png = await pixels(f.images.HCP_original);
    const webp = await pixels(pack.faces[f.id].detail);
    for (const image of [png, webp]) assert.deepEqual([image.width, image.height], f.size);
    // Canvas premultiplied-alpha rounding may differ by one on transparent edges.
    for (let i = 0; i < png.data.length; i++)
      if (Math.abs(png.data[i] - webp.data[i]) > 1) assert.fail('image mismatch on face ' + f.id);
    for (const line of geometry.faces[f.id].lines) {
      const [a, b] = line.points;
      const rgb = line.color
        .slice(1)
        .match(/../g)
        .map((s) => parseInt(s, 16));
      let hits = 0;
      // Sample along the centerline, allowing for dashes and occluding text.
      for (let j = 1; j < 100; j++) {
        const [x, y] = a.map((v, k) => Math.floor(v + ((b[k] - v) * j) / 100));
        const start = 4 * (x + y * png.width);
        if (rgb.every((value, k) => Math.abs(png.data[start + k] - value) < 28)) hits++;
      }
      assert.ok(hits > 10, 'missing stroke ' + line.bandId + ' on face ' + f.id + ' (' + hits + ' samples)');
      lines++;
    }
    for (const l of labels[f.id].labels) {
      // Read the middle of each digit's reserved overbar strip, not its glyph.
      const [left, top, right] = l.box;
      const advance = (right - left - 8) / 5.2;
      for (let i = 0; i < 4; i++) {
        const x = Math.round(l.xy[0] + advance * (i - 1.5));
        const dark = [3, 4, 5, 6].some((dy) => png.data[4 * (x + Math.round(top + dy) * png.width)] < 120);
        assert.equal(dark, l.indices[i] < 0, 'incorrect overbar ' + l.label + ' digit ' + i);
        if (dark) bars++;
      }
    }
  }
  assert.equal(lines, 252);
  assert.equal(bars, 88);
});

test('Each WebP/JPEG atlas tile most closely matches its signed full-resolution face', async () => {
  const sources = await Promise.all(
    model.faces.map((f) => loadImage(path.join(root, f.images.HCP_original)))
  );
  const atlases = await Promise.all(
    [pack.atlas, pack.fallback].map((file) => loadImage(path.join(root, file)))
  );
  const tiles = pack.faces.map(({ rect, size }, i) => {
    const [, , width, height] = rect;
    const ctx = createCanvas(width, height).getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    function sample(image, crop) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(image, ...crop, 0, 0, width, height);
      return ctx.getImageData(0, 0, width, height).data;
    }
    return {
      width,
      height,
      ref: sample(sources[i], [0, 0, ...size]),
      images: atlases.map((atlas) => sample(atlas, rect)),
    };
  });
  for (const tile of tiles)
    for (const image of tile.images) {
      // Different decoders/resamplers and JPEG compression preclude exact equality.
      const errors = tiles.map(({ width, height, ref }) => {
        if (width !== tile.width || height !== tile.height) return Infinity;
        let error = 0;
        for (let i = 0; i < image.length; i++) error += (image[i] - ref[i]) ** 2;
        return error;
      });
      const target = errors[tiles.indexOf(tile)];
      assert.equal(errors.filter((e) => e <= target).length, 1);
    }
});
