// Navigation is available to offline verification and research scripts only.
// Keep the teaching page free of the path planner and its graph search.
'use strict';
module.exports = function routes(C) {
  const {
    EPS,
    INCIDENCE_EPS,
    TAU,
    IDEAL_CA,
    Z,
    dot,
    cross,
    sub,
    scale,
    norm,
    unit,
    angle,
    mm,
    mv,
    rotation,
    primitive,
    zoneFromPlanes4,
    formatIndices,
    direction,
    directionFamily,
    orthogonalBasis,
  } = C;
  function segment(from, to, kind = 'geometric', bandId = null, axis, signedAngle) {
    from = unit(from);
    to = unit(to);
    const theta = signedAngle === undefined ? angle(from, to) : signedAngle;
    return {
      from,
      to,
      kind,
      bandId,
      axisC: axis ? unit(axis) : Math.abs(theta) < EPS ? null : unit(cross(from, to)),
      signedAngle: theta,
      angle: Math.abs(theta),
    };
  }
  function makeRoute(from, to, segments, type, extra = {}) {
    const totalAngle = segments.reduce((s, p) => s + p.angle, 0);
    return {
      status: totalAngle < EPS ? 'arrived' : 'ok',
      from: unit(from),
      to: unit(to),
      exactTargetMember: unit(to),
      type,
      segments,
      totalAngle,
      warnings: [],
      selectionRule:
        type === 'band' ? '先最少换带，再最小总角距，最后稳定 ID' : '指定定向射线之间的最短球面弧',
      ...extra,
    };
  }
  function planDirect(from, to, options = {}) {
    from = unit(from);
    to = unit(to);
    if (options.waypoint) {
      const a = planDirect(from, options.waypoint),
        b = planDirect(options.waypoint, to);
      if (![a, b].every((r) => ['ok', 'arrived'].includes(r.status)))
        return makeRoute(from, to, [], 'direct', {
          status: 'ambiguous-antipodal',
          warnings: ['所选路点仍留下对跖段，请换一个路点'],
        });
      return makeRoute(from, to, [...a.segments, ...b.segments], 'direct', {
        warnings: ['路线经过用户指定路点；不一定为全局最短弧'],
        waypoint: unit(options.waypoint),
      });
    }
    const n = cross(from, to),
      theta = angle(from, to);
    if (norm(n) < EPS && dot(from, to) < 0)
      return makeRoute(from, to, [], 'direct', {
        status: 'ambiguous-antipodal',
        totalAngle: Math.PI,
        warnings: ['对跖方向的最短大圆不唯一，请明确选择一个途经方向'],
      });
    const warnings = Math.PI - theta < 1e-5 ? ['接近对跖点，路线对端点变化敏感'] : [];
    return makeRoute(from, to, theta < EPS ? [] : [segment(from, to)], 'direct', { warnings });
  }
  function evaluateRoute(route, R0, fraction) {
    if (!['ok', 'arrived'].includes(route.status)) throw new Error('路线尚未确定');
    if (!Number.isFinite(fraction) || fraction < 0 || fraction > 1)
      throw new Error('预演进度必须在 0 到 1 之间');
    if (norm(sub(mv(R0, route.from), Z)) > 1e-8) throw new Error('起始取向必须把路线起点映射到 +Z');
    const travelled = fraction * route.totalAngle;
    let remainingTravel = travelled,
      R = R0.map((row) => row.slice()),
      s = route.from.slice(),
      tangent = null,
      segmentIndex = 0;
    for (let i = 0; i < route.segments.length; i++) {
      const p = route.segments[i],
        theta = Math.min(remainingTravel, p.angle),
        signed = p.signedAngle < 0 ? -theta : theta;
      segmentIndex = i;
      if (p.axisC) {
        R = mm(R, rotation(p.axisC, -signed));
        s = theta >= p.angle - EPS ? p.to.slice() : unit(mv(rotation(p.axisC, signed), p.from));
        tangent = scale(cross(p.axisC, s), p.signedAngle < 0 ? -1 : 1);
      }
      remainingTravel -= theta;
      if (remainingTravel <= EPS && !(theta >= p.angle - EPS && i + 1 < route.segments.length)) break;
    }
    if (fraction === 1) {
      s = route.to.slice();
      tangent = null;
    }
    return { s, R, travelled, remaining: Math.max(0, route.totalAngle - travelled), segmentIndex, tangent };
  }
  function gnomonic(value) {
    const v = unit(value);
    return v[2] <= 1e-10 ? null : [v[0] / v[2], v[1] / v[2]];
  }
  function clipCentreline(gD, halfWidth, halfHeight = halfWidth) {
    if (![halfWidth, halfHeight].every((x) => Number.isFinite(x) && x > 0))
      throw new Error('局部视窗范围无效');
    const [a, b, c] = gD,
      points = [];
    if (Math.hypot(a, b) < EPS) return null;
    const put = (p) => {
      if (
        Math.abs(p[0]) <= halfWidth + 1e-10 &&
        Math.abs(p[1]) <= halfHeight + 1e-10 &&
        !points.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-10)
      )
        points.push(p);
    };
    if (Math.abs(b) > EPS) for (const x of [-halfWidth, halfWidth]) put([x, (-c - a * x) / b]);
    if (Math.abs(a) > EPS) for (const y of [-halfHeight, halfHeight]) put([(-c - b * y) / a, y]);
    return points.length >= 2 ? points.slice(0, 2) : null;
  }
  // Incidence for routing must be as strict as node equality. A looser
  // annotation tolerance could put the endpoint and its foot at the same
  // phase on one band and create a spurious full turn.
  const onBand = (band, ray) => Math.abs(dot(band.gHat, ray)) < EPS;
  function buildBandGraph(bands, extraPoints = []) {
    const nodes = [],
      edges = [];
    const addNode = (v, exactIndices, sourceKind = 'band-intersection', requestedId) => {
      v = unit(v);
      const existing = nodes.find((n) => norm(sub(n.cartesian, v)) < EPS);
      if (existing) return existing;
      const id =
        requestedId ||
        (exactIndices
          ? `zone:${exactIndices.join(',')}`
          : `ray:${v.map((x) => (Math.abs(x) < 1e-14 ? '0' : x.toFixed(14))).join(',')}`);
      const node = {
        id,
        cartesian: v,
        signedCartesian: v,
        exactIndices: exactIndices || null,
        sourceKind,
        incidentBandIds: bands
          .filter((b) => onBand(b, v))
          .map((b) => b.id)
          .sort(),
      };
      nodes.push(node);
      return node;
    };
    for (let i = 0; i < bands.length; i++)
      for (let j = i + 1; j < bands.length; j++) {
        const a = bands[i],
          b = bands[j],
          v = cross(a.gHat, b.gHat);
        if (norm(v) < EPS) continue;
        let exact = null;
        if (a.fullIndices && b.fullIndices) {
          exact =
            a.fullIndices.length === 4
              ? zoneFromPlanes4(a.fullIndices, b.fullIndices)
              : primitive(cross(a.fullIndices, b.fullIndices));
          // Integer dual cross and Cartesian reciprocal cross have matching ray sign.
        }
        addNode(v, exact);
        addNode(scale(v, -1), exact && scale(exact, -1));
      }
    for (const p of extraPoints)
      addNode(p.cartesian || p.signedCartesian || p, p.exactIndices, p.sourceKind || 'route-endpoint', p.id);
    for (const band of bands) {
      const [u, v] = orthogonalBasis(band.gHat),
        incident = nodes
          .filter((n) => n.incidentBandIds.includes(band.id))
          .map((node) => ({ node, phase: Math.atan2(dot(node.cartesian, v), dot(node.cartesian, u)) }))
          .sort((a, b) => a.phase - b.phase || a.node.id.localeCompare(b.node.id));
      if (incident.length < 2) continue;
      for (let i = 0; i < incident.length; i++) {
        const a = incident[i],
          b = incident[(i + 1) % incident.length],
          delta = b.phase - a.phase + (i + 1 === incident.length ? TAU : 0);
        if (delta < EPS) continue;
        const p = segment(a.node.cartesian, b.node.cartesian, 'band', band.id, band.gHat, delta);
        edges.push({
          id: `${band.id}:${a.node.id}>${b.node.id}:+`,
          fromId: a.node.id,
          toId: b.node.id,
          ...p,
        });
        edges.push({
          id: `${band.id}:${b.node.id}>${a.node.id}:-`,
          fromId: b.node.id,
          toId: a.node.id,
          ...segment(b.node.cartesian, a.node.cartesian, 'band', band.id, band.gHat, -delta),
        });
      }
    }
    nodes.sort((a, b) => a.id.localeCompare(b.id));
    edges.sort((a, b) => a.id.localeCompare(b.id));
    return { nodes, edges, bands };
  }
  function compareCost(a, b) {
    if (a.switches !== b.switches) return a.switches - b.switches;
    if (Math.abs(a.length - b.length) > 1e-11) return a.length - b.length;
    return a.signature.localeCompare(b.signature);
  }
  function planBandRoute(from, to, bands, options = {}) {
    from = unit(from);
    to = unit(to);
    const waypoint = options.waypoint ? unit(options.waypoint) : null;
    const theta = angle(from, to);
    if (theta < EPS && (!waypoint || angle(from, waypoint) < EPS))
      return makeRoute(from, to, [], 'band', { switches: 0, accessAngle: 0, waypoints: [] });
    if (norm(cross(from, to)) < EPS && dot(from, to) < 0 && !options.waypoint)
      return makeRoute(from, to, [], 'band', {
        status: 'ambiguous-antipodal',
        totalAngle: Math.PI,
        warnings: ['对跖方向有多个等长沿带路线，请先指定途经方向'],
      });
    const noConnection = (reason) =>
      makeRoute(from, to, [], 'band', {
        status: 'no-connection',
        warnings: [reason],
        totalAngle: 0,
        switches: null,
        accessAngle: 0,
      });
    if (!bands.length) return noConnection('当前所选带集为空，没有沿带路线；可保留直接几何路线');
    const onStart = bands.some((b) => onBand(b, from)),
      onTarget = bands.some((b) => onBand(b, to)),
      onWaypoint = !waypoint || bands.some((b) => onBand(b, waypoint));
    if (!options.allowAccess && (!onStart || !onTarget || !onWaypoint))
      return noConnection(
        `${!onStart ? '起点' : !onTarget ? '目标' : '途经方向'}不在所选带上；严格沿带模式不吸附端点`
      );
    const extras = [
        { id: 'route:start', cartesian: from },
        { id: 'route:target', cartesian: to },
      ],
      connectors = [],
      warnings = [];
    if (waypoint) extras.push({ id: 'route:waypoint', cartesian: waypoint, sourceKind: 'selected-waypoint' });
    function accessFeet(endpoint, start, role) {
      for (const b of bands) {
        let foot = cross(b.gHat, cross(endpoint, b.gHat));
        if (norm(foot) < EPS) {
          foot = orthogonalBasis(b.gHat)[0];
          warnings.push('某接入垂足不唯一，采用该带的固定参考方位');
        }
        foot = unit(foot);
        extras.push({
          id: `access:${role}:${start ? 'out' : 'in'}:${b.id}`,
          cartesian: foot,
          sourceKind: 'geometric-access-foot',
        });
        connectors.push({ start, endpoint, foot, bandId: b.id });
      }
    }
    if (!onStart) accessFeet(from, true, 'start');
    if (!onTarget) accessFeet(to, false, 'target');
    if (!onWaypoint) {
      accessFeet(waypoint, false, 'waypoint');
      accessFeet(waypoint, true, 'waypoint');
    }
    const graph = buildBandGraph(bands, extras);
    const findNode = (v) => graph.nodes.find((n) => norm(sub(n.cartesian, v)) < EPS);
    const source = findNode(from),
      dest = findNode(to),
      via = waypoint ? findNode(waypoint) : null;
    for (const link of connectors) {
      const a = findNode(link.start ? link.endpoint : link.foot),
        b = findNode(link.start ? link.foot : link.endpoint);
      graph.edges.push({
        id: `access:${a.id}>${b.id}:${link.bandId}`,
        fromId: a.id,
        toId: b.id,
        ...segment(a.cartesian, b.cartesian, 'access'),
      });
    }
    const adjacency = new Map(graph.nodes.map((n) => [n.id, []]));
    for (const edge of graph.edges) adjacency.get(edge.fromId).push(edge);
    const initial = {
        node: source.id,
        band: null,
        visitedWaypoint: !via || source.id === via.id,
        switches: 0,
        length: 0,
        signature: '',
        previous: null,
        edge: null,
      },
      queue = [initial];
    const stateKey = (state) => `${state.node}|${state.band || ''}|${state.visitedWaypoint ? 1 : 0}`,
      best = new Map([[stateKey(initial), initial]]);
    let found = null;
    while (queue.length) {
      queue.sort(compareCost);
      const current = queue.shift(),
        key = stateKey(current);
      if (best.get(key) !== current) continue;
      if (current.node === dest.id && current.visitedWaypoint) {
        found = current;
        break;
      }
      for (const edge of adjacency.get(current.node)) {
        // Endpoints outside the bands are one-way geometric connectors only.
        const nextBand = edge.bandId || current.band,
          next = {
            node: edge.toId,
            band: nextBand,
            visitedWaypoint: current.visitedWaypoint || (via && edge.toId === via.id),
            switches:
              current.switches + (edge.bandId && current.band && edge.bandId !== current.band ? 1 : 0),
            length: current.length + edge.angle,
            signature: `${current.signature}/${edge.id}`,
            previous: current,
            edge,
          };
        const nextKey = stateKey(next),
          previous = best.get(nextKey);
        if (!previous || compareCost(next, previous) < 0) {
          best.set(nextKey, next);
          queue.push(next);
        }
      }
    }
    if (!found) return noConnection('当前所选带集无连通路线；可保留直接几何路线');
    const selected = [],
      waypointIds = [];
    for (let state = found; state.edge; state = state.previous) {
      selected.push(state.edge);
      waypointIds.push(state.node);
    }
    selected.reverse();
    waypointIds.reverse();
    const accessAngle = selected.filter((p) => p.kind === 'access').reduce((s, p) => s + p.angle, 0);
    if (accessAngle > EPS) warnings.push('接入 / 离开几何段不沿所选带；它的角距单独计入路线');
    return makeRoute(from, to, selected, 'band', {
      switches: found.switches,
      accessAngle,
      waypoint,
      warnings: [...new Set(warnings)],
      waypoints: waypointIds.map((id) => graph.nodes.find((n) => n.id === id)),
      graph,
    });
  }
  function referencesAlongRoute(route, references, tolerance = 1e-7) {
    const results = [];
    let offset = 0;
    for (const p of route.segments) {
      for (const ref of references) {
        const v = unit(ref.cartesian);
        if (!p.axisC || Math.abs(dot(p.axisC, v)) > tolerance) continue;
        let along = Math.atan2(dot(p.axisC, cross(p.from, v)), dot(p.from, v));
        if (p.signedAngle < 0) along = -along;
        if (along < -tolerance) along += TAU;
        if (along >= -tolerance && along <= p.angle + tolerance) {
          const distance = offset + Math.max(0, along);
          if (!results.some((r) => r.id === ref.id && Math.abs(r.distance - distance) < tolerance))
            results.push({ ...ref, distance, bandId: p.bandId, kind: p.kind });
        }
      }
      offset += p.angle;
    }
    return results.sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id));
  }
  // Annotation adds explanatory band incidence; it never changes a shortest
  // geometric segment into a graph edge or changes the requested target.
  function annotateRouteBands(route, bands) {
    return {
      ...route,
      segments: route.segments.map((p) => {
        const common =
          p.axisC && p.kind !== 'access'
            ? bands
                .filter(
                  (b) =>
                    Math.abs(dot(b.gHat, p.from)) < INCIDENCE_EPS &&
                    Math.abs(dot(b.gHat, p.to)) < INCIDENCE_EPS &&
                    Math.abs(Math.abs(dot(unit(p.axisC), b.gHat)) - 1) < INCIDENCE_EPS
                )
                .sort((a, b) => a.id.localeCompare(b.id))[0]
            : null;
        return { ...p, commonBandId: common ? common.id : null };
      }),
    };
  }
  function routeReferencePoles(route, references, bands) {
    const merged = references.map((ref) => ({
      ...ref,
      cartesian: unit(ref.cartesian),
      sourceKinds: [ref.sourceKind || 'reference-catalogue'],
    }));
    const nodes = [...(route.graph?.nodes || []), ...(route.waypoints || [])];
    for (const node of nodes) {
      if (!node.exactIndices) continue;
      const cartesian = unit(node.cartesian || node.signedCartesian);
      const existing = merged.find((ref) => norm(sub(ref.cartesian, cartesian)) < 1e-8);
      const incidentBandIds = bands
        .filter((b) => Math.abs(dot(b.gHat, cartesian)) < INCIDENCE_EPS)
        .map((b) => b.id)
        .sort();
      // Route endpoints and access feet are not invented exact zone nodes.
      if (incidentBandIds.length < 2) continue;
      if (existing) {
        existing.sourceKind = 'band-intersection';
        existing.incidentBandIds = incidentBandIds;
        existing.exactIndices = node.exactIndices.slice();
        existing.sourceKinds = [...new Set([...existing.sourceKinds, 'band-intersection'])];
      } else
        merged.push({
          id: node.id,
          indices: node.exactIndices.slice(),
          exactIndices: node.exactIndices.slice(),
          cartesian,
          label: formatIndices(node.exactIndices),
          sourceKind: 'band-intersection',
          sourceKinds: ['band-intersection'],
          incidentBandIds,
        });
    }
    for (const ref of merged)
      ref.incidentBandIds = bands
        .filter((b) => Math.abs(dot(b.gHat, ref.cartesian)) < INCIDENCE_EPS)
        .map((b) => b.id)
        .sort();
    return referencesAlongRoute(route, merged);
  }
  function nearestReference(s, references) {
    return (
      references
        .map((ref) => ({ ...ref, deviation: angle(s, ref.cartesian) }))
        .sort((a, b) => a.deviation - b.deviation || a.id.localeCompare(b.id))[0] || null
    );
  }
  function familyTarget(crystal, value, current, ca = IDEAL_CA) {
    const members = directionFamily(crystal, value).map((p) => ({
      indices: p,
      cartesian: unit(direction(crystal, p, ca)),
      label: formatIndices(p),
    }));
    members.sort(
      (a, b) =>
        angle(current, a.cartesian) - angle(current, b.cartesian) ||
        a.indices.join(',').localeCompare(b.indices.join(','))
    );
    return { members, selected: members[0] };
  }
  return {
    planDirect,
    planBandRoute,
    buildBandGraph,
    evaluateRoute,
    gnomonic,
    clipCentreline,
    referencesAlongRoute,
    annotateRouteBands,
    routeReferencePoles,
    nearestReference,
    familyTarget,
  };
};
