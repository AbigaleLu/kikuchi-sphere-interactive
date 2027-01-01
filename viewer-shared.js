/* 正交投影图册。三种简明图共用各自的面顶点计算与拾取带中心线。 */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const canvas = $('viewer'),
    ctx = canvas.getContext('2d');
  const cubicData = window.KIKUCHI_MODEL,
    lite = window.KIKUCHI_LITE;
  let data = cubicData;
  if (
    !ctx ||
    !data ||
    !lite ||
    !window.KikuchiTextureSlot ||
    !window.createKikuchiTextures ||
    !window.KikuchiCore ||
    !window.KikuchiStructure
  ) {
    $('loading').textContent = '页面资料未能载入，请刷新后重试。';
    return;
  }
  // All rotations act on Cartesian triples. The legacy face.hkl field
  // stores DIRECT direction indices (including four-index HCP).
  const C = window.KikuchiCore, A = window.KikuchiAtlas, S = window.KikuchiStructure;
  const T = window.KikuchiSpatial;
  // A missing optional atlas should not take the two cubic drawings offline.
  const hcp = window.HCPUI && window.KIKUCHI_HCP;
  if (!hcp)
    document.querySelectorAll('[data-model]').forEach((button) => {
      if (button.dataset.model === 'HCP') {
        button.disabled = true;
        button.title = 'HCP 资料未载入，请刷新后重试。';
      }
    });
  const { add, sub, scale: mul, dot, cross, unit } = C;
  const normalizeQ = (q) => mul(q, 1 / Math.hypot(...q));
  const quat = (axis, angle) => [...mul(axis, Math.sin(angle / 2)), Math.cos(angle / 2)];
  const compose = (a, b) =>
    normalizeQ([
      ...add(add(mul(b.slice(0, 3), a[3]), mul(a.slice(0, 3), b[3])), cross(a, b)),
      a[3] * b[3] - dot(a.slice(0, 3), b.slice(0, 3)),
    ]);
  function rotate(v) {
    const t = mul(cross(q, v), 2);
    return add(v, add(mul(t, q[3]), cross(q, t)));
  }
  const home = () => compose(quat([1, 0, 0], 0.38), quat([0, 1, 0], -0.6));
  const params = new URLSearchParams(location.search);
  let q = home(),
    model = ['FCC', 'BCC', 'HCP'].includes(params.get('crystal')) ? params.get('crystal') : 'FCC';
  let edition = params.get('edition') === 'day' ? 'day' : 'teaching',
    zoom = 1,
    selected = null,
    highlight = false;
  let restoredOrientation = false;
  const components = (params.get('q') || '').split(',');
  if (components.length === 4 && components.every((v) => v.trim())) {
    const sharedQ = components.map(Number),
      length = Math.hypot(...sharedQ);
    if (Number.isFinite(length) && length > 0.1) {
      q = normalizeQ(sharedQ);
      restoredOrientation = true;
    }
  }
  if (/^\d+(\.\d+)?$/.test(params.get('zoom') || ''))
    zoom = Math.max(0.55, Math.min(2.6, Number(params.get('zoom')) / 100));
  if (model === 'HCP' && !hcp) {
    // Do not reinterpret a saved hexagonal pose in a cubic frame.
    model = 'FCC';
    q = home();
    restoredOrientation = false;
    params.delete('face');
    params.delete('compare');
  }
  if (model === 'HCP') {
    data = hcp;
    edition = 'teaching';
    if (!restoredOrientation) q = [0, 0, 0, 1];
  }

  let width = 0,
    height = 0,
    padding = 110,
    scale = 1,
    visible = [],
    spinning = false;
  let lessonPaused = false;
  let frame = 0,
    lastTime = 0,
    ready = false;
  let radius;
  const textures = window.createKikuchiTextures();
  const isLite = Boolean(textures.loadDetail);
  const retryModel = $(isLite ? 'retry-model' : 'retry');
  const preview = $('face-preview'),
    previewCtx = preview.getContext('2d');
  let pack = null,
    loadVersion = 0,
    dpr = 1,
    settleTimer = 0;
  const textureKey = () => (edition === 'day' ? model : model + '_original');
  const pointers = new Map();
  let gestureStart = null,
    dragged = false,
    pinched = false;

  // 图片像素坐标到面平面的仿射基底，任意三点即可确定。
  for (const source of [cubicData, hcp].filter(Boolean)) {
    source.radius = Math.max(...source.faces.flatMap((f) => f.vertices.map((v) => Math.hypot(...v))));
    source.directions = source.faces.map((face) => face.hkl);
    for (const face of source.faces) {
      const [a, b, c] = face.imagePolygon;
      const e = sub(face.vertices[1], face.vertices[0]),
        f = sub(face.vertices[2], face.vertices[0]);
      const bx = b[0] - a[0],
        by = b[1] - a[1],
        cx = c[0] - a[0],
        cy = c[1] - a[1];
      const det = bx * cy - by * cx;
      face.u = mul(sub(mul(e, cy), mul(f, by)), 1 / det);
      face.v = mul(sub(mul(f, bx), mul(e, cx)), 1 / det);
      face.origin = sub(sub(face.vertices[0], mul(face.u, a[0])), mul(face.v, a[1]));
      face.center = face.center || mul(face.vertices.reduce(add, [0, 0, 0]), 1 / face.vertices.length);
    }
  }
  radius = data.radius;
  // Separate ordinary browsing memory from the explicit close-packed comparison.
  const viewMemory = { cubic: null, hcp: null };
  let activePair = null,
    comparisonActive = false;
  // The orientation link is independent of being on either special axis.
  // A free rotation dismisses the layer cutaway but keeps the link.
  const canLink = Boolean(hcp && A?.relativeFrame && T);
  let linked = canLink && params.get('align') === '1' && (!params.has('crystal') || params.get('crystal') === model);
  let referenceAnchor = null, bandAnchor = null;
  let cubicEdition = model === 'HCP' ? (params.get('cubic') === 'day' ? 'day' : 'teaching') : edition;
  const atlasFor = (id) => id === 'HCP' ? hcp : cubicData;
  const stateKey = (id) => (id === 'HCP' ? 'hcp' : 'cubic');
  const bandMaps = new Map();
  let bandMap = null,
    bandLabels = null,
    band = null;
  const picker = $('band-picker');
  function bandsFor(id) {
    if (!bandMaps.has(id)) bandMaps.set(id, T.bandMap(atlasFor(id),id));
    return bandMaps.get(id);
  }
  function readAnchor(key, isBand) {
    if (!linked) return null;
    const raw = params.get(key);
    if (!raw || raw.length > 40) return null;
    const [crystal, text] = raw.split(':');
    if (!['FCC','BCC','HCP'].includes(crystal) || raw !== crystal + ':' + text) return null;
    const indices = isBand ? bandsFor(crystal)?.bands.find(b => b.id === raw)?.indices :
      atlasFor(crystal).directions.find(v => v.join(',') === text);
    return indices ? {crystal,indices} : null;
  }
  function mappedReference() {
    if (!linked || !referenceAnchor) return undefined;
    return A.parallelDirection(referenceAnchor.crystal, model, referenceAnchor.indices, data.directions, hcp.cOverA);
  }
  const crystalNames = {FCC:'面心立方', BCC:'体心立方', HCP:'六方密排'};
  const facingLinkAxis = id => {
    const v = rotate(unit(C.direction(model, A.correspondence[model][id], hcp.cOverA)));
    return !spinning && C.norm(sub(v, C.Z)) < S.ALIGN_EPS;
  };
  function showLinkedLabels(mode) {
    for (const id of Object.keys(crystalNames)) {
      $('pair-' + id).textContent = mode ? S.label(A.correspondence[id][mode]) : crystalNames[id];
    }
  }
  function updateLink() {
    const button = $('link-views');
    button.hidden = !canLink;
    button.setAttribute('aria-pressed',String(linked));
    $('link-label').textContent = linked ? '解除对照' : '锁定对照';
    $('link-tools').hidden = !linked;
    if (window.HCPUI) window.HCPUI.comparison(model, linked ? null : activePair);
    if (!linked) return showLinkedLabels(null);
    const pair = A.correspondence[model];
    let mode = null;
    for (const id of ['normal','dense']) {
      const el = $('link-' + id);
      el.textContent = (id === 'normal' ? '正看 ' : '侧看 ') + S.label(pair[id]);
      const selected = facingLinkAxis(id);
      el.setAttribute('aria-pressed',String(selected));
      if (selected) mode = id;
    }
    showLinkedLabels(mode);
    const hiddenRef = referenceAnchor && !mappedReference();
    const hiddenBand = bandAnchor && !band;
    $('link-status').hidden = !(hiddenRef || hiddenBand);
    $('link-status').textContent = hiddenRef || hiddenBand
      ? '保留方位，切回可看' + (hiddenRef && hiddenBand ? '原参考和带线' : hiddenRef ? '原参考' : '原带线')
      : '';
  }
  function rememberReference(ref) {
    referenceAnchor = linked && ref ? {crystal:ref.crystal, indices:ref.indices.slice()} : null;
    updateLink();
  }
  function toggleLink() {
    if (!canLink) return;
    cancelPeek();
    updateCrystalView();
    linked = !linked;
    if (linked) {
      viewMemory[stateKey(model)] = snapshot();
      if (model !== 'HCP') cubicEdition = edition;
    }
    rememberReference(crystalView?.reference);
    bandAnchor = linked && band ? {crystal:model, indices:band.indices} : null;
    comparisonActive = linked && !!activePair;
    updateLink();
    schedule();
  }
  function prepareBands() {
    // The Day scans are independent references, not the Strict vector net.
    // Never pick an invisible Strict line or apply a mask to the wrong scan.
    bandLabels = model === 'HCP' ? window.KikuchiLabelBoxes : window.KikuchiCubicLabels?.[model];
    const available = !!T && !!bandLabels;
    const enabled = available && edition === 'teaching';
    bandMap = enabled ? bandsFor(model) : null;
    if (!bandMap || band?.crystal !== model) band = null;
    if (bandMap && linked && bandAnchor)
      band = A.parallelBand(bandAnchor.crystal,model,bandAnchor.indices,bandMap.bands,hcp.cOverA);
    $('band-tools').hidden = !bandMap;
    $('band-teaching').hidden = !available || edition !== 'day';
    $('gesture-hint').classList.toggle('band-hint', !!bandMap || !$('band-teaching').hidden);
    picker.replaceChildren();
    if (!bandMap) return;
    function option(parent, value, text) {
      const o = document.createElement('option');
      o.value = value;
      o.textContent = text;
      parent.append(o);
    }
    option(picker, '', '点线看晶面');
    const label = window.KikuchiStructure.label;
    const names = { basal: '基面', prism: '柱面', pyramid: '锥面' };
    for (const family of data.legends[model]) {
      let group = picker;
      if (model !== 'HCP') {
        group = document.createElement('optgroup');
        group.label = family.label + ' 反射';
        picker.append(group);
      }
      for (const b of bandMap.bands) {
        if (b.family === family.label)
          option(group, b.id, (names[b.category] || '晶面') + ' ' + label(b.indices, true));
      }
    }
  }
  function selectBand(id) {
    cancelPeek();
    band = bandMap?.bands.find((b) => b.id === id) || null;
    bandAnchor = linked && band ? {crystal:model,indices:band.indices} : null;
    updateLink();
    picker.value = band?.id || '';
    $('band-clear').hidden = !band;
    if (band) {
      // The layer cutaway and band section cannot occupy the same canvas.
      crystalView?.exitLayers();
      picker.style.borderColor = band.color;
    } else picker.style.borderColor = '';
    if (ready) drawPreview();
    schedule();
  }
  picker.addEventListener('change', (e) => selectBand(e.target.value));
  $('band-clear').addEventListener('click', () => selectBand(null));
  $('band-exit').addEventListener('click', () => selectBand(null));
  // Invert the projected texture basis only for hits inside a visible facet.
  // A tap on an index label should still select the local face, not a line
  // hidden underneath the white backplate.
  function onBandLabel(face, point) {
    const boxes = bandLabels?.[face.id];
    if (!boxes) return false;
    const [u, v] = [face.u, face.v].map(rotate);
    const det = u[0] * v[1] - u[1] * v[0];
    if (Math.abs(det) < C.EPS) return true;
    const [dx, dy] = sub(point, project(rotate(face.origin)));
    const x = (dx * v[1] + dy * v[0]) / (scale * det);
    const y = (-dy * u[0] - dx * u[1]) / (scale * det);
    return boxes.some(([a, b, c, d]) => x >= a && x <= c && y >= b && y <= d);
  }
  function strokeBand(context, index, toScreen, thickness) {
    if (!band) return;
    const piece = band.segments.find((s) => s.faceId === index);
    if (!piece) return;
    context.save();
    const face = data.faces[index];
    const boxes = bandLabels?.[index];
    if (boxes) {
      // The exact same UV rectangles travel with the facet, including roll.
      // Punch out the white backplates so negative signs remain readable.
      const path = (points) => {
        points.forEach((v, i) => (i ? context.lineTo(...toScreen(v)) : context.moveTo(...toScreen(v))));
        context.closePath();
      };
      context.beginPath();
      path(face.vertices);
      for (const [x0, y0, x1, y1] of boxes) {
        path(
          [
            [x0, y0],
            [x1, y0],
            [x1, y1],
            [x0, y1],
          ].map(([x, y]) => add(face.origin, add(mul(face.u, x), mul(face.v, y))))
        );
      }
      context.clip('evenodd');
    }
    context.globalCompositeOperation = 'multiply';
    context.strokeStyle = band.color;
    context.lineCap = 'round';
    context.beginPath();
    context.moveTo(...toScreen(piece.from));
    context.lineTo(...toScreen(piece.to));
    context.lineWidth = thickness * 2.7;
    context.globalAlpha = 0.15;
    context.stroke();
    if (band.dashed) context.setLineDash([thickness * 2.3, thickness * 1.7]);
    context.globalAlpha = 0.97;
    context.lineWidth = thickness;
    context.stroke();
    context.restore();
  }
  const snapshot = () => ({ q: q.slice(), zoom, selected, edition });
  function markDirection() {
    // A selected side face never changes the signed viewing direction.
    const facing = (vector) => {
      const [x, y, z] = rotate(vector);
      return z > 0 && Math.hypot(x, y) <= window.KikuchiStructure.ALIGN_EPS;
    };
    document.querySelectorAll('[data-view]').forEach((button) => {
      const vector = unit(button.dataset.view.split('').map(Number));
      button.setAttribute('aria-pressed', String(model !== 'HCP' && facing(vector)));
    });
    hcp?.presets.forEach((p, i) =>
      $('hcp-view-' + i).setAttribute('aria-pressed', String(model === 'HCP' && facing(p.vector)))
    );
    activePair =
      !hcp || model === 'BCC' ? null : hcp.comparison.pairs.find((p) => facing(p[model].vector)) || null;
    if (linked) comparisonActive = Boolean(activePair);
    updateLink();
  }
  function switchModel(next, comparisonQ = null) {
    cancelPeek();
    if ((!hcp && next === 'HCP') || !['FCC', 'BCC', 'HCP'].includes(next)) return;
    if (next === model) return;
    const previous = model,
      wasComparison = comparisonActive;
    if (!comparisonActive && !linked) viewMemory[stateKey(model)] = snapshot();
    if (linked) {
      // F_source and F_target send the same reference triad to crystal
      // coordinates. R_target F_target = R_source F_source, including roll.
      comparisonQ = compose(q, A.frameQuaternion(A.relativeFrame(next, previous, hcp.cOverA)));
    }
    if (linked && previous !== 'HCP') cubicEdition = edition;
    model = next;
    band = null;
    data = model === 'HCP' ? hcp : cubicData;
    radius = data.radius;
    setSpin(false);
    highlight = false;
    if (comparisonQ) {
      q = comparisonQ;
      edition = linked && next !== 'HCP' ? cubicEdition : 'teaching';
      selected = frontFace();
      comparisonActive = true;
    } else {
      comparisonActive = false;
      activePair = null;
      if (stateKey(previous) !== stateKey(next) || wasComparison) {
        const saved = viewMemory[stateKey(next)];
        if (saved) {
          q = saved.q.slice();
          zoom = saved.zoom;
          selected = saved.selected;
          edition = saved.edition;
        } else {
          q = next === 'HCP' ? [0, 0, 0, 1] : home();
          zoom = 1;
          selected = null;
          edition = 'teaching';
          uprightFront();
        }
      }
      if (model === 'HCP') edition = 'teaching';
    }
    setZoom(zoom);
    markDirection();
    setModel();
  }
  function compareCrystal() {
    cancelPeek();
    if (!activePair || model === 'BCC') return;
    const m = hcp.comparison.quaternionFtoH;
    const change = model === 'FCC' ? [-m[0], -m[1], -m[2], m[3]] : m;
    switchModel(model === 'FCC' ? 'HCP' : 'FCC', compose(q, change));
  }

  // Only the main viewer turns. Always derive a frame from the saved pose,
  // including roll. Returning copies q exactly instead of undoing increments.
  let peek = null;
  const crystalView = window.LinkedCrystalView
    ? window.LinkedCrystalView.create(cancelPeek, () => selectBand(null), rememberReference)
    : null;
  const peekButton = $('peek');
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  function cancelPeek() {
    if (!peek) return;
    q = peek.origin;
    peek = null;
    peekButton.setAttribute('aria-pressed', 'false');
    markDirection();
    schedule();
  }
  function beginPeek(pointer, replay = false) {
    if (peek || pointers.size || !ready || !crystalView) return;
    updateCrystalView();
    const pose = crystalView.peekPose();
    if (!pose) return;
    setSpin(false);
    clearTimeout(settleTimer);
    peek = { origin: q.slice(), pose, pointer, progress: 0, last: null, returning: false, replay };
    peekButton.setAttribute('aria-pressed', 'true');
    schedule();
  }
  function applyPeekPose(p) {
    const fraction = p.progress ** 2 * (3 - 2 * p.progress);
    p.angle = p.pose.angle * fraction;
    q = compose(quat(p.pose.axis, p.angle), p.origin);
  }
  function stepPeek(time) {
    const p = peek;
    const dt = p.last === null ? 0 : Math.max(0, time - p.last);
    p.last = time;
    const step = reducedMotion?.matches ? 1 : dt / 460;
    p.progress = C.clamp(p.progress + (p.returning ? -step : step), 0, 1);
    if (p.returning && !p.progress) return cancelPeek();
    applyPeekPose(p);
    if (p.progress === 1 && p.replay) {
      p.arrived ??= time;
      if (time - p.arrived > 800) p.returning = true;
    }
    if (p.progress < 1 || p.replay || p.returning) schedule();
  }
  function releasePeek(pointer) {
    if (!peek || peek.pointer !== pointer) return;
    peek.returning = true;
    peek.last = null;
    schedule();
  }
  peekButton.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || peek) return;
    beginPeek(e.pointerId);
    if (peek && e.isTrusted !== false) peekButton.setPointerCapture(e.pointerId);
  });
  peekButton.addEventListener('pointerup', (e) => releasePeek(e.pointerId));
  for (const event of ['pointercancel', 'lostpointercapture'])
    peekButton.addEventListener(event, (e) => {
      if (peek && peek.pointer === e.pointerId && !peek.returning) cancelPeek();
    });
  peekButton.addEventListener('contextmenu', (e) => e.preventDefault());
  peekButton.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') cancelPeek();
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (!e.repeat) beginPeek(e.key);
  });
  peekButton.addEventListener('keyup', (e) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      releasePeek(e.key);
    }
  });
  // A screen reader can activate a button without keydown or pointerdown.
  peekButton.addEventListener('click', (e) => {
    if (!e.detail && !peek) beginPeek(null, true);
  });
  peekButton.addEventListener('blur', cancelPeek);
  window.addEventListener('blur', cancelPeek);
  function updateCrystalView() {
    if (!crystalView) return;
    const face = selected === null ? null : data.faces[selected];
    crystalView.update({
      crystal: model,
      quaternion: q.slice(),
      previewing: Boolean(peek),
      previewAngle: peek?.angle || 0,
      band: band ? { crystal: band.crystal, indices: band.indices, reflection: band.reflection, color: band.color } : null,
      cOverA: hcp?.cOverA ?? C.IDEAL_CA,
      referenceDirections: data.directions,
      linkedReference: mappedReference(),
      selectedFace: face ? { index: selected, indices: face.hkl.slice() } : null,
      comparison: {
        pairId: activePair ? activePair.id : null, active: comparisonActive,
        // A BCC stop can remember the previous FCC/HCP cut without
        // drawing close-packed ABC/ABA layers on a BCC lattice.
        parkLayers: linked && model === 'BCC' && !band && !peek &&
          (facingLinkAxis('normal') || facingLinkAxis('dense')),
      },
    });
  }

  function schedule() {
    if (!frame && !document.hidden) frame = requestAnimationFrame(draw);
  }
  function project(v) {
    return [width / 2 + v[0] * scale, height / 2 - v[1] * scale];
  }
  function draw(time) {
    frame = 0;
    if (peek && !lessonPaused) stepPeek(time);
    const paused = $('guide-dialog')?.open || lessonPaused;
    if (spinning && !paused && !document.hidden && !pointers.size) {
      const dt = lastTime ? Math.min((time - lastTime) / 1000, 0.05) : 0;
      q = compose(quat([0, 1, 0], dt * 0.22), q);
    }
    lastTime = time;
    updateCrystalView();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    scale = (Math.min(width * (padding < 50 ? 0.48 : 0.41), Math.max(height * 0.45, height - padding) * 0.47) / radius) * zoom;
    visible = data.faces
      .map((face, i) => ({ face, i, normal: rotate(face.normal), depth: rotate(face.center)[2] }))
      .filter((f) => f.normal[2] > 0.00001)
      .sort((a, b) => a.depth - b.depth);
    if (ready)
      for (const item of visible) {
        const { face, i } = item;
        const poly = face.vertices.map((v) => project(rotate(v)));
        item.screen = poly;
        ctx.save();
        ctx.beginPath();
        poly.forEach((p, k) => (k ? ctx.lineTo(...p) : ctx.moveTo(...p)));
        ctx.closePath();
        ctx.fillStyle = '#fff';
        ctx.fill();
        ctx.clip();
        ctx.save();
        if (band) ctx.globalAlpha = 0.51;
        const o = project(rotate(face.origin)),
          u = rotate(face.u),
          v = rotate(face.v);
        ctx.transform(u[0] * scale, -u[1] * scale, v[0] * scale, -v[1] * scale, ...o);
        drawTexture(ctx, i);
        ctx.restore();
        strokeBand(ctx, i, (v) => project(rotate(v)), Math.max(2.1, Math.min(3.4, scale * 0.011)));
        ctx.restore();
        ctx.beginPath();
        poly.forEach((p, k) => (k ? ctx.lineTo(...p) : ctx.moveTo(...p)));
        ctx.closePath();
        const outline = !band && highlight && selected === i;
        ctx.strokeStyle = outline ? '#176d78' : '#53617055';
        ctx.lineWidth = outline ? 1.8 : 0.65;
        ctx.stroke();
      }
    if (spinning && !paused && !document.hidden) schedule();
  }
  function resize() {
    const rect = canvas.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    // The slot already excludes controls in PiP and in the guide.
    padding = parseFloat(window.getComputedStyle?.(canvas).getPropertyValue('--view-inset') || '110');
    // On a small high-density screen use the pixel budget freed by omitting
    // the atlas. Keep the old 1.5 MP limit and the old raster fallback.
    const density = window.devicePixelRatio || 1;
    const maxDpr = window.KikuchiOverviewPaths && window.Path2D?.prototype.addPath ? 3 : 1.5;
    const budget = Math.sqrt(1500000 / Math.max(1, width * height));
    const limit = isLite ? Math.min(maxDpr,budget) : Math.max(2,Math.min(3,budget));
    dpr = Math.min(density,limit);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    schedule();
  }
  function setZoom(value) {
    cancelPeek();
    zoom = Math.max(0.55, Math.min(2.6, value));
    $('zoom').value = Math.round(zoom * 100);
    $('zoom-value').value = `${Math.round(zoom * 100)}%`;
    $('zoom-out').disabled = zoom <= 0.55;
    $('zoom-in').disabled = zoom >= 2.6;
    schedule();
  }
  function drawTexture(target, index) {
    textures.draw(target, index, selected);
  }
  function drawPreview() {
    if (!ready || selected === null) {
      previewCtx.clearRect(0, 0, preview.width, preview.height);
      return;
    }
    const direction = edition === 'day' ? data.faces[selected].textDirections[model] : [1, 0];
    window.drawKikuchiPreview(preview, pack.faces[selected].size, direction, (ctx) => {
      const face = data.faces[selected];
      const marked = band?.segments.some((s) => s.faceId === selected);
      // The HD artwork already has a mask. Match that boundary while the
      // vector overview is standing in for it, including during rotation.
      if (edition === 'teaching') {
        ctx.beginPath();
        face.imagePolygon.forEach(([x,y],i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
        ctx.closePath();
        ctx.clip();
      }
      if (marked) ctx.globalAlpha = 0.5;
      drawTexture(ctx, selected);
      if (!marked) return;
      ctx.globalAlpha = 1;
      // Invert the actual UV basis, including print rounding on cubic faces.
      // This stays inside the preview transform and never changes the pose.
      const { u, v, origin } = face;
      const n = cross(u, v);
      const dual = [cross(v, n), cross(n, u)].map((a) => mul(a, 1 / dot(n, n)));
      strokeBand(
        ctx,
        selected,
        (p) => dual.map((axis) => dot(sub(p, origin), axis)),
        5
      );
    });
  }

  function selectFace(index, mark = false, force = false) {
    const changed = selected !== index;
    selected = index;
    highlight = mark;
    if (!ready) return;
    const face = data.faces[index];
    $('face-label').textContent = face.label;
    preview.setAttribute(
      'aria-label',
      `${edition === 'teaching' ? '低指数简明版' : 'Austin P. Day 原图版'} ${model} ${face.label} 晶向附近的图案`
    );
    $('face-description').textContent =
      `${face.vertices.length === 6 ? '六边形' : face.vertices.length === 3 ? '三角形' : model === 'HCP' ? '四边形' : '正方形'}面 · ${model === 'HCP' ? '主晶向' : '中心晶向'} ${face.label}`;
    $('face-picker').value = String(index);
    if (isLite && (changed || force || !textures.hasDetail())) loadDetail(index);
    drawPreview();
    schedule();
  }
  function showProgress(barId, textId, p) {
    const bar = $(barId);
    bar.hidden = false;
    const bytes = (n) => (n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB' : Math.round(n / 1024) + ' KB');
    if (p.total > 0) {
      bar.max = p.total;
      bar.value = Math.min(p.loaded, p.total);
    } else bar.removeAttribute('value');
    const amount =
      p.total > 0
        ? `${Math.min(100, Math.floor((p.loaded / p.total) * 100))}% · ${bytes(p.loaded)} / ${bytes(p.total)}`
        : `已接收 ${bytes(p.loaded)}`;
    $(textId).textContent =
      p.phase === 'decode'
        ? '图纸即将加载完成…'
        : p.phase === 'stalled'
          ? `图纸加载较慢，请稍候…（${amount}）`
          : `图纸加载进度：${amount}`;
  }
  async function loadDetail(index) {
    textures.clearDetail();
    $('detail-progress').hidden = true;
    $('retry-detail').hidden = true;
    if (document.hidden || spinning) {
      $('detail-status').textContent = '停止旋转后显示高清图。';
      return;
    }
    const version = loadVersion;
    $('detail-status').hidden = false;
    $('detail-status').textContent = '正在载入此面高清图…';
    try {
      const image = await textures.loadDetail(index, (p) =>
        showProgress('detail-progress', 'detail-status', p)
      );
      if (!image || version !== loadVersion || selected !== index) return;
      $('detail-progress').hidden = true;
      $('detail-status').textContent = '高清细节已载入';
      $('detail-status').hidden = true;
      drawPreview();
      schedule();
    } catch (error) {
      if (version !== loadVersion || selected !== index) return;
      $('detail-progress').hidden = true;
      $('detail-status').textContent =
        error.message === '下载超时'
          ? '高清图下载超时，可重试；仍可旋转查看。'
          : '高清图暂未载入，仍可旋转查看。';
      $('retry-detail').hidden = false;
    }
  }
  async function loadModel() {
    const version = ++loadVersion;
    clearTimeout(settleTimer);
    textures.clear();
    ready = false;
    pack = lite.sets[textureKey()];
    canvas.setAttribute('aria-busy', 'true');
    $('face-picker').disabled = true;
    $('loading').hidden = false;
    $('loading').classList.remove('loading-inline');
    retryModel.hidden = true;
    $('loading-message').textContent = '正在载入 ' + model + (edition === 'day' ? ' 原图版…' : ' 简明版…');
    if (isLite) {
      $('retry-detail').hidden = true;
      $('detail-progress').hidden = true;
      $('detail-status').textContent = '';
    }
    $('face-label').textContent = '—';
    $('face-description').textContent = '正在载入局部图案…';
    preview.setAttribute('aria-label', '局部图案待载入');
    drawPreview();
    schedule();
    try {
      const image = await textures.load(pack, (p) => {
        if (version !== loadVersion) return;
        if (isLite) showProgress('loading-progress', 'loading-message', p);
        else {
          $('loading-message').textContent = model + ' 高清图 ' + p.loaded + ' / ' + p.total;
          if (!p.available) return;
          if (!ready) {
            ready = true;
            $('loading').classList.add('loading-inline');
            $('face-picker').disabled = false;
            selectFace(selected ?? frontFace(),highlight);
          }
          if (p.index === selected) drawPreview();
          schedule();
        }
      }, textureKey(), selected ?? frontFace());
      if (!image || version !== loadVersion) return;
      ready = true;
      $('loading').hidden = true;
      canvas.setAttribute('aria-busy', 'false');
      $('face-picker').disabled = false;
      selectFace(selected === null ? frontFace() : selected, highlight, true);
      schedule();
    } catch (error) {
      if (version !== loadVersion) return;
      if (isLite) $('loading-progress').hidden = true;
      if (!ready) $('face-description').textContent = '图案未载入';
      canvas.setAttribute('aria-busy', 'false');
      $('loading-message').textContent = ready ? '部分高清图未载入，可继续转动。' :
        error.message === '下载超时'
          ? '球体下载超时，请检查网络后重试。'
          : '球体加载失败，请检查网络后重试。';
      retryModel.hidden = false;
    }
  }
  function settleFace() {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      if (ready && !spinning && !pointers.size && !document.hidden) selectFace(frontFace());
    }, 180);
  }
  function frontFace() {
    return data.faces.reduce(
      (best, f, i) => (rotate(f.normal)[2] > rotate(data.faces[best].normal)[2] ? i : best),
      0
    );
  }
  function setModel() {
    prepareBands();
    updateLink();
    picker.value = band?.id || '';
    picker.style.borderColor = band?.color || '';
    $('band-clear').hidden = !band;
    document
      .querySelectorAll('[data-model]')
      .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.model === model)));
    const name = crystalNames[model];
    $('model-tag').replaceChildren(document.createTextNode(model + ' '));
    const span = document.createElement('span');
    span.textContent = name;
    $('model-tag').append(span);
    document
      .querySelectorAll('[data-edition]')
      .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.edition === edition)));
    $('edition-tag').textContent = edition === 'teaching' ? '低指数简明版' : 'Austin P. Day 原图版';
    $('legend-block').hidden = edition === 'day';
    $('download-block').hidden = edition === 'day' || model === 'HCP';
    window.HCPUI?.update(model);
    $('face-picker').replaceChildren(
      ...data.faces.map((face, i) => {
        const option = document.createElement('option');
        option.value = String(i);
        option.textContent = face.label + ' 晶向';
        return option;
      })
    );
    $('legend').replaceChildren();
    for (const line of data.legends[model]) {
      const item = document.createElement('span');
      item.className = 'legend-item';
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 20 6');
      const stroke = document.createElementNS(svg.namespaceURI, 'line');
      Object.entries({
        x1: 0,
        y1: 3,
        x2: 20,
        y2: 3,
        stroke: line.color,
        'stroke-width': 1.6,
        'stroke-dasharray': line.dash || '',
      }).forEach(([k, v]) => stroke.setAttribute(k, v));
      svg.append(stroke);
      item.append(svg, document.createTextNode(line.label));
      $('legend').append(item);
    }
    loadModel();
  }
  function setSpin(value) {
    cancelPeek();
    const wasSpinning = spinning;
    spinning = value;
    lastTime = 0;
    if (value) clearPreset();
    $('spin').setAttribute('aria-pressed', String(value));
    $('spin').textContent = value ? '停止旋转' : '自动旋转';
    schedule();
    if (value && isLite) {
      clearTimeout(settleTimer);
      textures.clearDetail();
      $('detail-progress').hidden = true;
      drawPreview();
      $('detail-status').textContent = '停止旋转后显示高清图。';
    } else if (wasSpinning && !value) settleFace();
  }
  function setView(direction) {
    cancelPeek();
    // In a linked frame, tilt the *current* on-screen vector onto +z.
    // The operation is identical from any of the three equivalent views.
    const from = linked ? rotate(unit(direction)) : unit(direction);
    const axis = cross(from, C.Z);
    const tilt = Math.hypot(...axis) < C.EPS
      ? from[2] < 0 ? quat([1, 0, 0], Math.PI) : [0, 0, 0, 1]
      : quat(unit(axis), C.angle(from, C.Z));
    q = linked ? compose(tilt, q) : tilt;
    comparisonActive = false;
    if (!linked) uprightFront();
    setSpin(false);
    selectFace(frontFace());
    markDirection();
  }
  function uprightFront() {
    const face = data.faces[frontFace()];
    // Fixed atlas roll for a new preset. Text correction stays in drawPreview.
    const right = rotate(face.u);
    q = compose(quat([0, 0, 1], -Math.atan2(right[1], right[0])), q);
  }
  function clearPreset() {
    comparisonActive = false;
    document.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
    activePair = null;
    hcp?.presets.forEach((_, i) => $('hcp-view-' + i).setAttribute('aria-pressed', 'false'));
    window.HCPUI?.comparison(model, null);
    updateLink();
    if (linked) {
      showLinkedLabels(null);
      for (const id of ['normal', 'dense']) $('link-' + id).setAttribute('aria-pressed','false');
    }
  }
  function reset() {
    cancelPeek();
    selectBand(null);
    comparisonActive = false;
    q = model === 'HCP' ? [0, 0, 0, 1] : home();
    uprightFront();
    setSpin(false);
    setZoom(1);
    selectFace(frontFace());
    markDirection();
  }
  function setEdition(next) {
    if (model === 'HCP' || next === edition) return;
    cancelPeek();
    comparisonActive = linked && !!activePair;
    edition = next;
    cubicEdition = edition;
    setModel();
  }
  document.querySelectorAll('[data-edition]').forEach((b) =>
    b.addEventListener('click', () => setEdition(b.dataset.edition))
  );
  $('band-teaching').addEventListener('click', () => setEdition('teaching'));
  document
    .querySelectorAll('[data-model]')
    .forEach((b) => b.addEventListener('click', () => switchModel(b.dataset.model)));
  document
    .querySelectorAll('[data-view]')
    .forEach((b) => b.addEventListener('click', () => setView(b.dataset.view.split('').map(Number))));
  hcp?.presets.forEach((p, i) => $('hcp-view-' + i).addEventListener('click', () => setView(p.vector)));
  $('compare-crystal').addEventListener('click', compareCrystal);
  $('link-views').addEventListener('click', toggleLink);
  for (const id of ['normal','dense']) $('link-' + id).addEventListener('click', () => {
    if (linked) setView(C.direction(model, A.correspondence[model][id], hcp.cOverA));
  });
  $('zoom').addEventListener('input', (e) => setZoom(Number(e.target.value) / 100));
  $('zoom-out').addEventListener('click', () => setZoom(zoom - 0.15));
  $('zoom-in').addEventListener('click', () => setZoom(zoom + 0.15));
  $('spin').addEventListener('click', () => setSpin(!spinning));
  $('reset').addEventListener('click', reset);
  retryModel.addEventListener('click', loadModel);
  if (isLite) $('retry-detail').addEventListener('click', () => selectFace(selected, true, true));
  $('face-picker').addEventListener('change', (e) => {
    const face = data.faces[Number(e.target.value)];
    if (face) setView(C.direction(model, face.hkl, hcp?.cOverA));
  });
  function currentViewUrl(page) {
    // Switching files stays local. Share only the public page and view state.
    const localShare = !page && location.protocol === 'file:';
    const entry = isLite ? 'index-lite.html' : 'index-drawings.html';
    const url = new URL(
      localShare ? 'https://abigalelu.github.io/kikuchi-sphere-interactive/' + entry : location.href
    );
    url.hash = '';
    url.search = '';
    if (page) url.pathname = url.pathname.replace(/[^/]*$/, page);
    url.searchParams.set('edition', edition);
    url.searchParams.set('crystal', model);
    url.searchParams.set('q', q.map((v) => v.toFixed(6)).join(','));
    url.searchParams.set('zoom', String(Math.round(zoom * 100)));
    if (selected !== null) url.searchParams.set('face', String(selected));
    if (comparisonActive && activePair) url.searchParams.set('compare', activePair.id);
    if (band) url.searchParams.set('band', band.id);
    if (linked) {
      url.searchParams.set('align','1');
      if (referenceAnchor) url.searchParams.set('refFrom',referenceAnchor.crystal + ':' + referenceAnchor.indices);
      if (bandAnchor) url.searchParams.set('bandFrom',bandAnchor.crystal + ':' + bandAnchor.indices);
      if (model === 'HCP' && cubicEdition === 'day') url.searchParams.set('cubic','day');
    }
    if (crystalView) {
      updateCrystalView();
      crystalView.writeURL(url);
    }
    return url;
  }
  $('render-mode-link').addEventListener('click', () => {
    setSpin(false);
    $('render-mode-link').href = currentViewUrl(isLite ? 'index-drawings.html' : 'index-lite.html').href;
  });
  $('share').addEventListener('click', async () => {
    setSpin(false);
    const url = currentViewUrl();
    try {
      await navigator.clipboard.writeText(url.href);
      $('share-status').textContent = '已复制，可直接分享当前视角';
      $('share-fallback').hidden = true;
    } catch {
      const input = $('share-fallback');
      input.hidden = false;
      input.value = url.href;
      input.focus();
      input.select();
      $('share-status').textContent = '请复制下面的链接';
    }
  });

  function local(e) {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  function separation() {
    const p = [...pointers.values()];
    return Math.hypot(...sub(p[0], p[1]));
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    canvas.focus({ preventScroll: true });
    if (e.isTrusted !== false) canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, local(e));
    if (pointers.size === 1) {
      gestureStart = local(e);
      dragged = false;
      pinched = false;
    } else {
      pinched = true;
      dragged = true;
    }
    setSpin(false);
    clearTimeout(settleTimer);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    const old = pointers.get(e.pointerId),
      now = local(e),
      before = pointers.size === 2 ? separation() : 0;
    pointers.set(e.pointerId, now);
    if (pointers.size === 2) {
      if (before > 1) setZoom((zoom * separation()) / before);
      return;
    }
    const delta = sub(now, old);
    if (!dragged && gestureStart && Math.hypot(...sub(now, gestureStart)) > 4) {
      dragged = true;
      clearPreset();
    }
    if (dragged && !pinched && (delta[0] || delta[1])) {
      q = compose(compose(quat([1, 0, 0], delta[1] * 0.007), quat([0, 1, 0], delta[0] * 0.007)), q);
      schedule();
    }
  });
  function release(e) {
    if (!pointers.has(e.pointerId)) return;
    if (e.type === 'pointerup' && !dragged && !pinched && ready) {
      const p = local(e);
      const hit = [...visible].reverse().find((item) => {
        let inside = false;
        const poly = item.screen;
        if (!poly) return false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const a = poly[i],
            b = poly[j];
          if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0])
            inside = !inside;
        }
        return inside;
      });
      if (hit) {
        clearTimeout(settleTimer);
        if (bandMap && !onBandLabel(hit.face, p)) {
          const picked = T.pickBand(
            bandMap.byFace[hit.i],
            (v) => project(rotate(v)),
            p,
            e.pointerType === 'touch' ? 7 : 4
          );
          if (picked) selectBand(band?.id === picked ? null : picked);
        }
        selectFace(hit.i, true);
      }
    }
    pointers.delete(e.pointerId);
    if (!pointers.size) {
      gestureStart = null;
      if (dragged && !pinched) settleFace();
      else if (isLite && ready && !textures.hasDetail()) selectFace(selected ?? frontFace(), highlight);
    }
  }
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((event) =>
    canvas.addEventListener(event, release)
  );
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? height : 1;
      setZoom(zoom * Math.exp(-e.deltaY * unit * 0.001));
    },
    { passive: false }
  );
  canvas.addEventListener('keydown', (e) => {
    const keys = {
      ArrowLeft: [[0, 1, 0], -0.1],
      ArrowRight: [[0, 1, 0], 0.1],
      ArrowUp: [[1, 0, 0], -0.1],
      ArrowDown: [[1, 0, 0], 0.1],
    };
    if (e.key === 'Escape' && band) selectBand(null);
    else if (keys[e.key]) {
      e.preventDefault();
      setSpin(false);
      clearPreset();
      q = compose(quat(...keys[e.key]), q);
      schedule();
      settleFace();
    } else if (['+', '=', '-', '_', 'Home'].includes(e.key)) {
      e.preventDefault();
      e.key === 'Home' ? reset() : setZoom(zoom + (['-', '_'].includes(e.key) ? -0.1 : 0.1));
    }
  });
  document.addEventListener('visibilitychange', () => {
    cancelPeek();
    lastTime = 0;
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
      clearTimeout(settleTimer);
      if (isLite) {
        textures.clearDetail();
        $('detail-progress').hidden = true;
      }
      pointers.clear();
      gestureStart = null;
    } else {
      resize();
      if (ready && !spinning) selectFace(selected === null ? frontFace() : selected, highlight);
      schedule();
    }
  });
  window.addEventListener('pagehide', () => {
    cancelPeek();
    loadVersion++;
    textures.clear();
    ready = false;
    clearTimeout(settleTimer);
    cancelAnimationFrame(frame);
    frame = 0;
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) {
      resize();
      loadModel();
    }
  });
  $('guide-dialog')?.addEventListener('close', () => {
    lastTime = 0;
    schedule();
  });
  // Only the isolated, generated lesson page has a player. Its hand uses
  // real controls and the same hit tests as a human tap, also after resize.
  if (document.body.classList.contains('lesson')) {
    window.KikuchiLessonModel = {
      get ready() { return ready && width > 0 && height > 0; },
      get crystal() { return model; },
      get band() { return band; },
      get direction() { return crystalView?.current?.directionIndices; },
      finishTilt(held) {
        if (!held) return cancelPeek();
        if (!peek) return;
        peek.progress = 1;
        applyPeekPose(peek);
        schedule();
      },
      pause(value) {
        lessonPaused = value;
        if (peek) peek.last = null;
        if (!value) schedule();
      },
      reset() {
        cancelPeek();
        pointers.clear();
        clearTimeout(settleTimer);
        if (linked) toggleLink();
        if (model !== 'FCC') switchModel('FCC');
        if (edition !== 'teaching') setEdition('teaching');
        selectBand(null);
        crystalView?.exitLayers();
        updateCrystalView();
        if (crystalView?.reference) $('structure-lock').click();
        $('structure-column-clear').click();
        setZoom(1);
        setView([0, 0, 1]);
        resize();
      },
      linePoint() {
        const front = frontFace(), pieces = bandMap?.byFace[front];
        const target = pieces?.find(p => p.bandId === 'FCC:1,1,0');
        if (!target) return null;
        const toScreen = v => project(rotate(v));
        const first = toScreen(target.from), last = toScreen(target.to);
        // Keep clear of the white label, the facet edge and intersections.
        for (const t of [.82,.18,.77,.23,.7,.3,.89,.11]) {
          const point = add(mul(first, 1-t), mul(last, t));
          if (!onBandLabel(data.faces[front], point) &&
            T.pickBand(pieces, toScreen, point, 4) === target.bandId) return point;
        }
        return null;
      },
      columnPoint() {
        const s = crystalView?.current;
        if (!s) return null;
        const p = s.columns.find(c => c.atoms.length > 1 && Math.hypot(c.view[0],c.view[1]) < 1e-8);
        if (!p) return null;
        const r = $('crystal-view').getBoundingClientRect();
        return [r.width/2, r.height/2];
      }
    };
  }
  new ResizeObserver(resize).observe(canvas);
  window.addEventListener('resize', resize);
  if (!restoredOrientation) uprightFront();
  if (/^\d+$/.test(params.get('face') || '') && Number(params.get('face')) < data.faces.length)
    selected = Number(params.get('face'));
  if (linked) {
    referenceAnchor = readAnchor('refFrom', false);
    bandAnchor = readAnchor('bandFrom', true);
    if (!referenceAnchor && params.has('svref')) {
      const indices = data.directions.find(v => v.join(',') === params.get('svref'));
      if (indices) referenceAnchor = {crystal:model,indices};
    }
  }
  markDirection();
  comparisonActive = Boolean(activePair && (linked || params.get('compare') === activePair.id));
  setZoom(zoom);
  setModel();
  if (params.has('band') && !bandAnchor) selectBand(params.get('band'));
  resize();
})();
