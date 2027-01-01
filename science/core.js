/* Crystallography shared by the atlas builder and the live structure view.
 * Matrices are row arrays acting on column vectors. R is active crystal -> view.
 * Reciprocal vectors use |g| = 1/d without 2 pi; default lengths are relative.
 * No fixture, texture, DOM, network, or instrument dependency belongs here. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = {...api, ...require('./routes.cjs')(api)};
  else root.KikuchiCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const EPS = 1e-12, INCIDENCE_EPS = 1e-9, IDEAL_CA = Math.sqrt(8 / 3), TAU = 2 * Math.PI;
  const I3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], Z = [0, 0, 1];
  const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const add = (a, b) => a.map((x, i) => x + b[i]);
  const sub = (a, b) => a.map((x, i) => x - b[i]);
  const scale = (a, k) => a.map(x => x * k);
  const norm = a => Math.hypot(...a);
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  function unit(a) {
    const length = Array.isArray(a) && a.length === 3 && a.every(Number.isFinite) ? norm(a) : NaN;
    if (!Number.isFinite(length) || length < EPS) throw new Error('需要有限、非零的三维向量');
    return scale(a, 1 / length);
  }
  const mv = (m, v) => m.map(row => dot(row, v));
  const transpose = m => m[0].map((_, i) => m.map(row => row[i]));
  function mm(a,b) { const cols=transpose(b); return a.map(row => cols.map(col => dot(row, col))); }
  const determinant = m => dot(m[0], cross(m[1], m[2]));
  const angle = (a, b) => { a = unit(a); b = unit(b); return Math.atan2(norm(cross(a, b)), clamp(dot(a, b), -1, 1)); };
  function rotation(axis, theta) {
    if (!Number.isFinite(theta)) throw new Error('旋转角必须有限');
    const [x, y, z] = unit(axis), c = Math.cos(theta), s = Math.sin(theta), d = 1 - c;
    return [[c + x*x*d, x*y*d-z*s, x*z*d+y*s], [y*x*d+z*s, c+y*y*d, y*z*d-x*s], [z*x*d-y*s, z*y*d+x*s, c+z*z*d]];
  }
  function indices(value, count) {
    if (!Array.isArray(value) || value.length !== count || !value.every(Number.isSafeInteger) || !value.some(x => x !== 0)) throw new Error(`请输入 ${count} 个整数指数，且不能全为零`);
    if (count === 4 && value[0] + value[1] + value[2] !== 0) throw new Error('四指数必须满足前三项之和为零');
    return value.slice();
  }
  function crystalId(crystal) {
    const id = String(crystal).toUpperCase();
    if (!['FCC', 'BCC', 'HCP'].includes(id)) throw new Error('未知晶体结构');
    return id;
  }
  function parseIndices(text, crystalOrCount) {
    const count = typeof crystalOrCount === 'number' ? crystalOrCount : crystalId(crystalOrCount) === 'HCP' ? 4 : 3;
    if (Array.isArray(text)) return indices(text, count);
    let value = String(text).trim().replace(/[−–]/g, '-');
    if (/^[\[<(]/.test(value)) {
      const closing = {'[': ']', '<': '>', '(': ')'}[value[0]];
      if (value.at(-1) !== closing) throw new Error('指数括号不匹配');
      value = value.slice(1, -1).trim();
    }
    if (!/^[+-]?\d+(?:[\s,]+[+-]?\d+)+$/.test(value)) throw new Error('请用空格或逗号分隔整数，如 [1 0 -1 3]；不接受有歧义的紧凑写法');
    return indices(value.split(/[\s,]+/).map(Number), count);
  }
  const formatIndices = (v, planeKind = false) => `${planeKind ? '(' : '['}${v.join(' ')}${planeKind ? ')' : ']'}`;
  const overbarIndices = (v, planeKind = false) => `${planeKind ? '(' : '['}${v.map(x => x < 0 ? String(-x).split('').map(c => c + '\u0305').join('') : String(x)).join(' ')}${planeKind ? ')' : ']'}`;
  function metric(a = 1, ca = IDEAL_CA) {
    if (![a, ca].every(x => Number.isFinite(x) && x > 0)) throw new Error('a 和 c/a 必须为有限正数');
    return {a, c: a * ca, ca};
  }
  function bases(ca = IDEAL_CA, a = 1) {
    const m = metric(a, ca);
    return {A: [[a, -a/2, 0], [0, Math.sqrt(3)*a/2, 0], [0, 0, m.c]], B: [[1/a, 0, 0], [1/(Math.sqrt(3)*a), 2/(Math.sqrt(3)*a), 0], [0, 0, 1/m.c]]};
  }
  function direction4(value, ca = IDEAL_CA, a = 1) {
    const [u, v, t, w] = indices(value, 4), m = metric(a, ca), U = u-t, V = v-t;
    return [a*(U-V/2), a*Math.sqrt(3)/2*V, m.c*w];
  }
  function plane4(value, ca = IDEAL_CA, a = 1) {
    const [h, k, , l] = indices(value, 4), m = metric(a, ca);
    return [h/a, (h+2*k)/(Math.sqrt(3)*a), l/m.c];
  }
  function direction(crystal, value, ca = IDEAL_CA, a = 1) {
    if (crystalId(crystal) === 'HCP') return direction4(value, ca, a);
    metric(a, ca); return scale(indices(value, 3), a);
  }
  function plane(crystal, value, ca = IDEAL_CA, a = 1) {
    if (crystalId(crystal) === 'HCP') return plane4(value, ca, a);
    metric(a, ca); return scale(indices(value, 3), 1/a);
  }
  function gcd(a, b) { while (b) { const r = a % b; a = b; b = r; } return a; }
  function primitive(value, canonicalSign = false) {
    if (!value.every(Number.isSafeInteger)) throw new Error('整数运算超出安全范围');
    const d = value.reduce((g, x) => gcd(g, Math.abs(x)), 0);
    if (!d) throw new Error('平行输入没有唯一交点或共同晶面');
    let result = value.map(x => x / d || 0);
    if (canonicalSign && result.find(x => x !== 0) < 0) result = result.map(x => -x || 0);
    return result;
  }
  function commonPlane4(a, b) {
    a = indices(a, 4); b = indices(b, 4);
    const [h, k, l] = cross([a[0]-a[2], a[1]-a[2], a[3]], [b[0]-b[2], b[1]-b[2], b[3]]);
    if (!(h || k || l)) return null;
    return primitive([h, k, -h-k, l], true);
  }
  function zoneFromPlanes4(a, b) {
    a = indices(a, 4); b = indices(b, 4);
    const [U, V, W] = cross([a[0], a[1], a[3]], [b[0], b[1], b[3]]);
    if (!(U || V || W)) return null;
    return primitive([2*U-V, 2*V-U, -U-V, 3*W]);
  }
  // Integer representations of 6/mmm acting separately on direct and reciprocal
  // bases. For these chosen four-index bases, their integer maps coincide;
  // conversion to Cartesian emphatically does not coincide.
  function hexFamily(value) {
    value = indices(value, 4); const out = new Map();
    for (const mirrored of [false, true]) for (const zsign of [1, -1]) {
      let p = mirrored ? [value[0], value[2], value[1], value[3]*zsign] : [value[0], value[1], value[2], value[3]*zsign];
      for (let k = 0; k < 6; k++) { out.set(p.join(','), p); p = [-p[1] || 0, -p[2] || 0, -p[0] || 0, p[3] || 0]; }
    }
    return [...out.values()].sort((a,b) => a.join(',').localeCompare(b.join(',')));
  }
  function cubicFamily(value) {
    value = indices(value, 3); const out = new Map();
    for (const p of [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]) for (const a of [-1,1]) for (const b of [-1,1]) for (const c of [-1,1]) {
      const v = [a*value[p[0]] || 0, b*value[p[1]] || 0, c*value[p[2]] || 0]; out.set(v.join(','), v);
    }
    return [...out.values()].sort((a,b) => a.join(',').localeCompare(b.join(',')));
  }
  const directionFamily = (crystal, value) => crystalId(crystal) === 'HCP' ? hexFamily(value) : cubicFamily(value);
  const planeFamily = (crystal, value) => crystalId(crystal) === 'HCP' ? hexFamily(value) : cubicFamily(value);
  const SITES = {HCP: [[0,0,0], [2/3,1/3,1/2]], BCC: [[0,0,0],[1/2,1/2,1/2]], FCC: [[0,0,0],[0,1/2,1/2],[1/2,0,1/2],[1/2,1/2,0]]};
  function intensityFactor(crystal, hkl) {
    const id = crystalId(crystal); hkl = indices(hkl, 3);
    let re = 0, im = 0;
    for (const site of SITES[id]) { const phase = TAU * dot(hkl.map(x => x % 6), site); re += Math.cos(phase); im += Math.sin(phase); }
    return re*re + im*im;
  }
  function reflection(crystal, value, ca = IDEAL_CA, a = 1) {
    crystal = crystalId(crystal); value = indices(value, crystal === 'HCP' ? 4 : 3);
    const hkl = crystal === 'HCP' ? [value[0], value[1], value[3]] : value;
    const g = plane(crystal, value, ca, a), factor = intensityFactor(crystal, hkl);
    // Exact extinction rules avoid phase-cancellation errors for large indices.
    const parity = hkl.map(x => Math.abs(x % 2));
    const allowed = crystal === 'FCC' ? parity.every(x => x === parity[0]) : crystal === 'BCC' ? parity.reduce((s,x) => s+x,0) % 2 === 0 : !((hkl[0] % 3 - hkl[1] % 3) % 3 === 0 && parity[2] === 1);
    return {id: `${crystal}:${value.join(',')}`, fullIndices: value, normalClassId: `${crystal}:${primitive(value, true).join(',')}`, order: value.reduce((d,x) => gcd(d,Math.abs(x)),0), g, gHat: unit(g), d: 1/norm(g), dUnit: a===1?'relative a':'same units as a', allowed, factor, restrictionReason: allowed ? null : '等原子运动学结构因子消光'};
  }
  const FAMILY_SEEDS = {
    HCP: [[0,0,0,2],[1,0,-1,0],[1,1,-2,0],[1,0,-1,1],[1,0,-1,2]],
    FCC: [[1,1,1],[2,0,0],[2,2,0]],
    BCC: [[1,1,0],[2,0,0],[2,1,1]]
  };
  function familyDefinitions(crystal) {
    return FAMILY_SEEDS[crystalId(crystal)].map(seed => ({id: seed.join(','), indices: seed.slice(), label: `{${seed.join(' ')}}`, category: seed.length === 4 ? seed[0] === 0 && seed[1] === 0 ? 'basal' : seed[3] === 0 ? 'prism' : 'pyramid' : 'cubic'}));
  }
  function buildBands(crystal, ca = IDEAL_CA, selectedFamilies, definitions = familyDefinitions(crystal)) {
    crystal = crystalId(crystal); metric(1, ca);
    const chosen = selectedFamilies === undefined ? null : new Set(selectedFamilies.map(x => Array.isArray(x) ? x.join(',') : typeof x === 'object' ? x.id : x));
    const groups = new Map();
    for (const family of definitions) {
      if (chosen && !chosen.has(family.id) && !chosen.has(family.label)) continue;
      for (const value of planeFamily(crystal, family.indices)) {
        const r = reflection(crystal, value, ca); // full order BEFORE canonicalisation
        let band = groups.get(r.normalClassId);
        if (!band) {
          const normalIndices = primitive(value, true);
          band = {
            id: r.normalClassId, crystal, fullIndices: normalIndices,
            gHat: unit(plane(crystal, normalIndices, ca)),
            familyId: null, familyLabel: null, category: null,
            reflectionIds: [], reflections: [], representativeAllowedReflection: null
          };
          groups.set(r.normalClassId, band);
        }
        band.reflections.push(r);
        band.reflectionIds.push(r.id);
        // Keep both signs and every full order, but label the common line
        // with the lowest allowed positive representative, even if an extinct
        // or higher order family was supplied first.
        if (!r.allowed || r.fullIndices.find(x => x !== 0) < 0) continue;
        const previous = band.representativeAllowedReflection;
        if (!previous || r.order < previous.order || (r.order === previous.order && r.id < previous.id)) {
          band.representativeAllowedReflection = r;
          band.familyId = family.id;
          band.familyLabel = family.label;
          band.category = family.category;
        }
      }
    }
    // A forbidden reflection remains separately inspectable in reflection(); only
    // classes containing an allowed reflection in this finite display set render.
    return [...groups.values()].filter(b => b.representativeAllowedReflection).sort((a,b) => a.id.localeCompare(b.id)).map(b => ({...b, label: formatIndices(b.representativeAllowedReflection.fullIndices, true)}));
  }
  function referenceDirections(crystal, ca = IDEAL_CA) {
    crystal = crystalId(crystal);
    const seeds = crystal === 'HCP' ? [[0,0,0,1],[1,1,-2,0],[1,0,-1,0],[1,0,-1,1],[1,0,-1,2],[1,0,-1,3]] : [[0,0,1],[1,1,0],[1,1,1],[1,0,2],[1,1,2]];
    const out = new Map();
    for (const seed of seeds) for (const p of directionFamily(crystal, seed)) {
      const value = primitive(p), id = value.join(',');
      out.set(id, {id: `${crystal}:direction:${id}`, indices: value, cartesian: unit(direction(crystal,value,ca)), label: formatIndices(value), sourceKind: 'reference-catalogue', priority: seed.at(-1) === 3 ? 2 : 1});
    }
    return [...out.values()];
  }
  function orthogonalBasis(normal) {
    normal = unit(normal); let seed = [1,0,0];
    if (Math.abs(normal[1]) < Math.abs(normal[0]) && Math.abs(normal[1]) <= Math.abs(normal[2])) seed = [0,1,0];
    else if (Math.abs(normal[2]) < Math.abs(normal[0]) && Math.abs(normal[2]) < Math.abs(normal[1])) seed = [0,0,1];
    const u = unit(cross(normal, seed)); return [u, cross(normal,u)];
  }
  function orientationFor(s, roll = 0) {
    s = unit(s); const n = cross(s,Z), theta = angle(s,Z);
    const base = norm(n) < EPS ? dot(s,Z) < 0 ? rotation([1,0,0],Math.PI) : I3.map(r => r.slice()) : rotation(n,theta);
    return mm(rotation(Z,roll),base);
  }
  const currentDirection = R => unit(mv(transpose(R), Z));
  return {EPS,INCIDENCE_EPS,IDEAL_CA,I3,Z,TAU,dot,cross,add,sub,scale,norm,unit,clamp,mv,mm,transpose,determinant,angle,rotation,indices,parseIndices,formatIndices,overbarIndices,metric,bases,direction4,plane4,direction,plane,primitive,commonPlane4,zoneFromPlanes4,directionFamily,planeFamily,SITES,intensityFactor,reflection,familyDefinitions,buildBands,referenceDirections,orthogonalBasis,orientationFor,currentDirection};
});
