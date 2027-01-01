'use strict';
// Independent expectations come from the handoff fixtures and analytic identities.
// Every measured value below calls science/core.js used by the asset generator.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../science/core.js');
const F = JSON.parse(fs.readFileSync(path.join(__dirname,'./fixtures/golden_fixtures.json'),'utf8'));
const near = (a,b,tol=1e-10) => assert.ok(Math.abs(a-b)<=tol,`${a} differs from ${b}; tolerance ${tol}`);
const vec = (a,b,tol=1e-10) => near(C.norm(C.sub(a,b)),0,tol);
const degrees = x => x*180/Math.PI;
function rng(seed) { return () => ((seed = Math.imul(seed,1664525)+1013904223>>>0)/4294967296); }
const random=rng(20260920);
function randomVector() { return C.unit([random()-.5,random()-.5,random()-.5]); }
const hcpBands = C.buildBands('HCP');

test('golden: ideal metric and all HCP route vectors and angles',()=>{
  near(C.IDEAL_CA,F.ideal_ca);
  for(const n of F.hcp_route.nodes) {
    vec(C.direction4(n.uvtw),n.cartesian); vec(C.unit(C.direction4(n.uvtw)),n.unit);
    near(degrees(C.angle(C.Z,C.direction4(n.uvtw))),n.angle_from_c_deg);
    near(C.dot(C.plane4(F.hcp_route.plane),C.direction4(n.uvtw)),0);
  }
});
test('golden: direct / reciprocal separation and every c/a sweep',()=>{
  const p=F.same_indices_not_same_vector;
  near(degrees(C.angle(C.Z,C.direction4(p.indices))),p.direction_angle_from_c_deg);
  near(degrees(C.angle(C.Z,C.plane4(p.indices))),p.plane_normal_angle_from_c_deg);
  for(const q of F.ca_sweep) {
    near(degrees(C.angle(C.Z,C.direction4(p.indices,q.ca))),q.direction_angle_deg);
    near(degrees(C.angle(C.Z,C.plane4(p.indices,q.ca))),q.normal_angle_deg);
  }
  assert.ok(C.angle(C.Z,C.direction4(p.indices,1.4))>C.angle(C.Z,C.direction4(p.indices,1.95)));
  assert.ok(C.angle(C.Z,C.plane4(p.indices,1.4))<C.angle(C.Z,C.plane4(p.indices,1.95)));
});
test('golden: every cubic angle for FCC and BCC',()=>{
  for(const crystal of ['FCC','BCC']) for(const p of F.cubic_angles) near(degrees(C.angle(C.direction(crystal,p.from),C.direction(crystal,p.to))),p.angle_deg);
});
test('golden: all 24 structure factors are computed from equal atom sites',()=>{
  for(const p of F.equal_atom_structure_factor_squared) near(C.intensityFactor(p.structure,p.hkl),p.value);
});
test('golden: map travel right, target motion left; inverse R centres every sample',()=>{
  const p=F.screen_motion_example, route=C.planDirect(p.start,p.target);
  vec(route.segments[0].axisC,p.path_axis_crystal); near(degrees(route.totalAngle),p.angle_deg);
  for(const [i,f] of [0,.25,.5,.75,1].entries()) {
    const value=C.evaluateRoute(route,p.initial_R,f);
    vec(C.mv(value.R,value.s),C.Z);
    near(C.gnomonic(C.mv(value.R,p.target))[0],p.target_gnomonic_x[i]);
    if(f>0) assert.ok(value.s[0]>0);
  }
});
test('A and B are dual with relative lengths and finite positive metric',()=>{
  for(const ca of [1.4,C.IDEAL_CA,1.95]) {
    const {A,B}=C.bases(ca,2.3), dual=C.mm(C.transpose(A),B);
    dual.forEach((r,i)=>r.forEach((x,j)=>near(x,i===j?1:0)));
  }
  for(const ca of [0,-1,NaN,Infinity]) assert.throws(()=>C.direction4([1,0,-1,1],ca));
});
test('integer round trip, random zone law and incidence across metrics (250)',()=>{
  for(let i=0;i<250;i++) {
    const [h,k,l,u,v,w]=Array.from({length:6},()=>Math.floor(random()*11)-5);
    if(!(h||k||l)||!(u||v||w)) continue;
    const p=[h,k,-h-k,l], d=[u,v,-u-v,w], U=d[0]-d[2], V=d[1]-d[2];
    assert.deepEqual(C.primitive([2*U-V,2*V-U,-U-V,3*w]),C.primitive(d));
    const ca=1.3+random()*.8;
    near(C.dot(C.plane4(p,ca,2.5),C.direction4(d,ca,2.5)),C.dot(p,d),1e-9);
  }
});
test('parser supports signed multi-digit separated indices and rejects ambiguous or invalid input',()=>{
  assert.deepEqual(C.parseIndices('[12 0 -12 31]','HCP'),[12,0,-12,31]);
  assert.deepEqual(C.parseIndices('1,0,−1,3','HCP'),[1,0,-1,3]);
  assert.deepEqual(C.parseIndices('<1 -1 0>','FCC'),[1,-1,0]);
  for(const text of ['10-11','[0001]','1 0 0 1','0 0 0 0','NaN 0 0 1','Infinity 0 0 1','1.5 0 -1.5 1','[1 0 -1 1)','1 0 -1 9007199254740992','1,0,-1,']) assert.throws(()=>C.parseIndices(text,'HCP'));
  assert.throws(()=>C.unit([1,0,0,0])); assert.throws(()=>C.unit([0,0,0]));
  assert.equal(C.overbarIndices([-12,1,11,0]),'[1̅2̅ 1 11 0]');
});
test('exact dual cross products and explicit parallel degeneracy',()=>{
  assert.deepEqual(C.commonPlane4([0,0,0,1],[1,0,-1,1]),[1,-2,1,0]);
  assert.deepEqual(C.primitive(C.zoneFromPlanes4([0,0,0,2],[1,-2,1,0]),true),[1,0,-1,0]);
  assert.equal(C.commonPlane4([0,0,0,1],[0,0,0,2]),null);
  assert.equal(C.zoneFromPlanes4([0,0,0,1],[0,0,0,2]),null);
  for(let i=0;i<100;i++) {
    const p=[i%7-3,i%5-2,0,i%3+1];p[2]=-p[0]-p[1];
    const q=[i%4+1,1,0,i%6-3];q[2]=-q[0]-q[1];
    const z=C.zoneFromPlanes4(p,q); if(!z)continue;
    const cv=C.cross(C.plane4(p),C.plane4(q));
    vec(C.unit(C.direction4(z)),C.unit(cv));near(C.dot(C.plane4(p),C.direction4(z)),0,1e-9);near(C.dot(C.plane4(q),C.direction4(z)),0,1e-9);
  }
});
test('correct complete hex and cubic families preserve metric and signed rays',()=>{
  assert.equal(C.directionFamily('HCP',[0,0,0,1]).length,2);
  assert.equal(C.directionFamily('HCP',[1,1,-2,0]).length,6);
  assert.equal(C.directionFamily('HCP',[1,0,-1,0]).length,6);
  assert.equal(C.directionFamily('HCP',[1,0,-1,1]).length,12);
  assert.equal(C.directionFamily('HCP',[1,2,-3,4]).length,24);
  assert.equal(C.directionFamily('FCC',[1,2,3]).length,48);
  for(const kind of ['direction','plane']) for(const ca of [1.4,C.IDEAL_CA,1.95]) {
    const seed=[1,2,-3,4], family=C[`${kind}Family`]('HCP',seed), length=C.norm(C[kind]('HCP',seed,ca));
    for(const p of family) {assert.equal(p[0]+p[1]+p[2],0);near(C.norm(C[kind]('HCP',p,ca)),length);assert.ok(family.some(q=>q.every((x,i)=>x===-p[i])));}
    const rotated=C.mv(C.rotation(C.Z,Math.PI/3),C[kind]('HCP',seed,ca));
    vec(rotated,C[kind]('HCP',[-seed[1],-seed[2],-seed[0],seed[3]],ca));
  }
});
test('reflection extinctions / orders are separate from shared centreline classes',()=>{
  for(const [crystal,a,b] of [['HCP',[0,0,0,1],[0,0,0,2]],['FCC',[1,1,0],[2,2,0]],['BCC',[1,1,1],[2,2,2]]]) {
    const ra=C.reflection(crystal,a),rb=C.reflection(crystal,b);
    assert.equal(ra.allowed,false);assert.equal(rb.allowed,true);assert.equal(ra.normalClassId,rb.normalClassId);
    assert.equal(ra.order,1);assert.equal(rb.order,2);vec(ra.gHat,rb.gHat);near(ra.d,2*rb.d);
    assert.ok(C.norm(C.direction(crystal,a))>0);
  }
  assert.equal(C.reflection('FCC',[1000000,1,1]).allowed,false);
  assert.equal(C.reflection('BCC',[1000000,0,1]).allowed,false);
  assert.equal(C.reflection('HCP',[1000000,1,-1000001,1]).allowed,false);
});
test('finite display sets retain full allowed representatives and canonical class uniqueness',()=>{
  for(const crystal of ['HCP','FCC','BCC']) {
    const bands=C.buildBands(crystal);
    assert.equal(new Set(bands.map(b=>b.id)).size,bands.length);
    for(const band of bands) {assert.ok(band.representativeAllowedReflection.allowed);assert.ok(band.reflections.some(r=>r.allowed));for(const r of band.reflections) near(Math.abs(C.dot(r.gHat,band.gHat)),1);}
    assert.equal(C.buildBands(crystal,C.IDEAL_CA,[]).length,0);
    const one=C.familyDefinitions(crystal)[0];assert.ok(C.buildBands(crystal,C.IDEAL_CA,[one.id]).every(b=>b.familyId===one.id));
  }
  const basal=hcpBands.find(b=>b.category==='basal');assert.equal(basal.representativeAllowedReflection.order,2);
});
test('specific target never replaced by nearest family / antipodal and near-antipodal states',()=>{
  const target=C.unit([1,1,-4]),route=C.planDirect(C.Z,target);
  vec(route.to,target);assert.ok(route.totalAngle>Math.PI/2);
  assert.equal(C.planDirect(C.Z,C.Z).status,'arrived');
  assert.equal(C.planDirect(C.Z,[0,0,-1]).status,'ambiguous-antipodal');
  const nearOpposite=C.planDirect(C.Z,[1e-7,0,-1]);assert.equal(nearOpposite.status,'ok');assert.ok(nearOpposite.warnings.length);
  const via=C.planDirect(C.Z,[0,0,-1],{waypoint:[1,0,0]});near(via.totalAngle,Math.PI);vec(C.evaluateRoute(via,C.I3,1).s,[0,0,-1]);
  const family=C.familyTarget('HCP',[1,0,-1,1],C.Z);assert.equal(family.members.length,12);assert.ok(family.members.includes(family.selected));
});
test('arc progress, roll, and arbitrary active inverse transport (100 x 11)',()=>{
  for(let i=0;i<100;i++) {
    const a=randomVector(),b=randomVector(),route=C.planDirect(a,b),R0=C.orientationFor(a,(random()-.5)*6);
    for(let j=0;j<=10;j++) {
      const f=j/10,p=C.evaluateRoute(route,R0,f);near(C.norm(p.s),1);vec(C.mv(p.R,p.s),C.Z);
      near(C.angle(a,p.s),route.totalAngle*f);near(p.remaining,route.totalAngle*(1-f));near(C.determinant(p.R),1);
    }
  }
  const R=C.orientationFor(C.Z,Math.PI/2);vec(C.currentDirection(R),C.Z);vec([...C.gnomonic(C.mv(R,C.unit([1,0,1]))),0],[0,1,0]);
});
test('gnomonic rejects back / horizon, clips analytic lines, and keeps mathematical Y up',()=>{
  assert.equal(C.gnomonic([1,0,0]),null);assert.equal(C.gnomonic([1,0,-1]),null);assert.deepEqual(C.gnomonic(C.Z),[0,0]);
  near(C.gnomonic([0,1,1])[1],1);assert.equal(C.clipCentreline([0,0,1],1),null);assert.equal(C.clipCentreline([0,1,2],1),null);
  for(const g of [[1,2,.5],[1,0,0],[0,1,0],[1,1,0]]) for(const p of C.clipCentreline(g,2,1)) {near(g[0]*p[0]+g[1]*p[1]+g[2],0);assert.ok(Math.abs(p[0])<=2&&Math.abs(p[1])<=1);}
});
test('all graph nodes keep exact signed indices and all edges lie on their recorded band',()=>{
  for(const crystal of ['HCP','FCC','BCC']) {
    const bands=C.buildBands(crystal),graph=C.buildBandGraph(bands);
    for(const node of graph.nodes) {
      assert.ok(node.exactIndices);vec(C.unit(C.direction(crystal,node.exactIndices)),node.cartesian);
      assert.ok(node.incidentBandIds.length>=2);
      for(const id of node.incidentBandIds) near(C.dot(bands.find(b=>b.id===id).gHat,node.cartesian),0);
      assert.ok(graph.nodes.some(q=>C.norm(C.add(node.cartesian,q.cartesian))<1e-8));
    }
    for(const edge of graph.edges) {
      const b=bands.find(b=>b.id===edge.bandId);
      vec(C.mv(C.rotation(edge.axisC,edge.signedAngle),edge.from),edge.to);
      for(const f of [0,.3,.7,1]) near(C.dot(b.gHat,C.mv(C.rotation(edge.axisC,f*edge.signedAngle),edge.from)),0);
      assert.ok(edge.angle>0&&edge.angle<=Math.PI+1e-8);
    }
  }
});
test('standard HCP band route retains [10-13] catalogue reference independently of graph',()=>{
  const target=C.direction4([1,0,-1,1]),direct=C.planDirect(C.Z,target),route=C.planBandRoute(C.Z,target,hcpBands),refs=C.referenceDirections('HCP');
  assert.equal(route.status,'ok');assert.equal(route.switches,0);near(route.totalAngle,direct.totalAngle);
  const found=C.referencesAlongRoute(route,refs).find(p=>p.indices.join(',')==='1,0,-1,3');assert.ok(found);near(degrees(found.distance),19.47122063449069);
  assert.equal(found.sourceKind,'reference-catalogue');
  assert.ok(!route.graph.nodes.some(n=>n.exactIndices&&n.exactIndices.join(',')==='1,0,-1,3'));
});
test('strict band routing never snaps arbitrary endpoints; access is explicit and counted',()=>{
  const from=C.unit([.123,.457,.819]),to=C.unit([.374,.256,.191]);
  const strict=C.planBandRoute(from,to,hcpBands);assert.equal(strict.status,'no-connection');
  const route=C.planBandRoute(from,to,hcpBands,{allowAccess:true});assert.equal(route.status,'ok');
  assert.equal(route.segments[0].kind,'access');assert.equal(route.segments.at(-1).kind,'access');assert.ok(route.accessAngle>0);
  near(route.accessAngle,route.segments.filter(p=>p.kind==='access').reduce((s,p)=>s+p.angle,0));vec(route.from,from);vec(route.to,to);
  for(let i=0;i<=50;i++){const p=C.evaluateRoute(route,C.orientationFor(from,.2),i/50);vec(C.mv(p.R,p.s),C.Z);}
  assert.equal(C.planBandRoute(from,to,[],{allowAccess:true}).status,'no-connection');
});
test('band routing is deterministic, prioritizes fewer switches, and accumulates complete R',()=>{
  const bands=C.buildBands('BCC'),refs=C.referenceDirections('BCC');
  const a=refs.find(p=>p.indices.join(',')==='1,1,2').cartesian,b=refs.find(p=>p.indices.join(',')==='-1,0,2').cartesian;
  const r=C.planBandRoute(a,b,bands),again=C.planBandRoute(a,b,bands);
  assert.equal(r.status,'ok');assert.deepEqual(r.segments.map(p=>p.id),again.segments.map(p=>p.id));
  let last=null,switches=0;
  for(const p of r.segments) {if(last&&last!==p.bandId)switches++;last=p.bandId;}
  assert.equal(r.switches,switches);assert.ok(r.switches>=1);
  const R0=C.orientationFor(a,.8);
  for(let i=0;i<=100;i++){const v=C.evaluateRoute(r,R0,i/100);vec(C.mv(v.R,v.s),C.Z);}
  const direct=C.planDirect(a,b);assert.ok(r.totalAngle>=direct.totalAngle-1e-10);
});
test('single selected band ring and explicit antipodal waypoint are navigable',()=>{
  const bands=[{id:'equator',gHat:[0,0,1],fullIndices:[0,0,1]}];
  const a=[1,0,0],b=[0,1,0],r=C.planBandRoute(a,b,bands);assert.equal(r.status,'ok');near(r.totalAngle,Math.PI/2);assert.equal(r.switches,0);
  assert.equal(C.planBandRoute(a,[-1,0,0],bands).status,'ambiguous-antipodal');
  const via=C.planBandRoute(a,[-1,0,0],bands,{waypoint:b});assert.equal(via.status,'ok');near(via.totalAngle,Math.PI);vec(C.evaluateRoute(via,C.orientationFor(a),1).s,[-1,0,0]);
});
test('multi-segment route retains path-dependent roll and no waypoint upright reset',()=>{
  const from=[0,0,1],to=[1,0,0],via=[0,1,0],direct=C.planDirect(from,to),detour=C.planDirect(from,to,{waypoint:via});
  const a=C.evaluateRoute(direct,C.I3,1),b=C.evaluateRoute(detour,C.I3,1);
  vec(C.mv(a.R,to),C.Z);vec(C.mv(b.R,to),C.Z);assert.ok(C.norm(C.sub(C.mv(a.R,[0,1,0]),C.mv(b.R,[0,1,0])))>1);
});

test('least-switch objective matches independent analytical two-band enumeration (40 pairs)',()=>{
  const bands=C.buildBands('BCC'),nodes=C.buildBandGraph(bands).nodes;
  for(let i=0;i<40;i++) {
    const a=nodes[(i*17)%nodes.length].cartesian,b=nodes[(i*29+7)%nodes.length].cartesian;
    if(C.angle(a,b)<1e-10||Math.PI-C.angle(a,b)<1e-10)continue;
    const fromBands=bands.filter(g=>Math.abs(C.dot(g.gHat,a))<1e-9),toBands=bands.filter(g=>Math.abs(C.dot(g.gHat,b))<1e-9);
    const common=fromBands.find(g=>toBands.includes(g));
    let expected=common?C.angle(a,b):Infinity;
    if(!common)for(const p of fromBands)for(const q of toBands)for(const sign of [-1,1]) {
      const junction=C.scale(C.unit(C.cross(p.gHat,q.gHat)),sign);
      expected=Math.min(expected,C.angle(a,junction)+C.angle(junction,b));
    }
    const route=C.planBandRoute(a,b,bands);
    assert.equal(route.switches,common?0:1);near(route.totalAngle,expected);
  }
});
test('waypoint route minimizes switches globally, not each leg independently',()=>{
  const from=C.direction4([1,0,-1,0]),to=C.direction4([-1,0,1,-2]),waypoint=C.direction4([2,-1,-1,0]);
  const route=C.planBandRoute(from,to,hcpBands,{waypoint});
  // Independent review found the shorter two-leg solution costs 2 switches;
  // complete state=(node,band,visitedWaypoint) must prefer this 1-switch route.
  assert.equal(route.status,'ok');assert.equal(route.switches,1);near(route.totalAngle,3.105610120706598);
  assert.ok(route.waypoints.some(p=>C.angle(p.cartesian,waypoint)<1e-10));
  const R0=C.orientationFor(from,.7);
  for(let i=0;i<=100;i++){const v=C.evaluateRoute(route,R0,i/100);vec(C.mv(v.R,v.s),C.Z);}
});
test('off-band waypoint requires explicit access and route must really visit it',()=>{
  const from=C.Z,to=C.direction4([1,0,-1,1]),waypoint=C.unit([.254,.593,.817]);
  assert.equal(C.planBandRoute(from,to,hcpBands,{waypoint}).status,'no-connection');
  const route=C.planBandRoute(from,to,hcpBands,{waypoint,allowAccess:true});
  assert.equal(route.status,'ok');assert.ok(route.accessAngle>0);
  assert.ok(route.waypoints.some(p=>C.angle(p.cartesian,waypoint)<1e-10));
  for(let i=0;i<=30;i++){const v=C.evaluateRoute(route,C.I3,i/30);vec(C.mv(v.R,v.s),C.Z);}
});
test('shortest geometry identifies its selected common band without relabelling route kind',()=>{
  const route=C.planDirect(C.Z,C.direction4([1,0,-1,1])),annotated=C.annotateRouteBands(route,hcpBands);
  assert.equal(annotated.segments[0].kind,'geometric');assert.equal(annotated.segments[0].bandId,null);
  assert.equal(annotated.segments[0].commonBandId,'HCP:1,-2,1,0');
  assert.equal(route.segments[0].commonBandId,undefined);near(route.totalAngle,annotated.totalAngle);vec(route.to,annotated.to);
  const other=C.annotateRouteBands(C.planDirect([.213,.455,.839],[.637,.171,-.347]),hcpBands);
  assert.equal(other.segments[0].commonBandId,null);
});
test('route poles merge real band junctions with independently retained catalogue-only references',()=>{
  const refs=C.referenceDirections('HCP'),route=C.planBandRoute(C.Z,C.direction4([1,0,-1,1]),hcpBands);
  const poles=C.routeReferencePoles(route,refs,hcpBands),catalogOnly=poles.find(p=>p.indices.join(',')==='1,0,-1,3');
  assert.equal(catalogOnly.sourceKind,'reference-catalogue');assert.equal(catalogOnly.incidentBandIds.length,1);near(degrees(catalogOnly.distance),19.47122063449069);
  const start=poles.find(p=>p.distance<1e-10);assert.equal(start.sourceKind,'band-intersection');assert.ok(start.sourceKinds.includes('reference-catalogue'));assert.ok(start.incidentBandIds.length>=2);
  for(let i=0;i<poles.length;i++) for(let j=i+1;j<poles.length;j++) assert.ok(C.angle(poles[i].cartesian,poles[j].cartesian)>1e-8 || Math.abs(poles[i].distance-poles[j].distance)>1e-8);
  for(const p of poles) for(const bid of p.incidentBandIds) near(C.dot(hcpBands.find(b=>b.id===bid).gHat,p.cartesian),0);
  assert.ok(poles.filter(p=>p.sourceKind==='band-intersection').every(p=>p.incidentBandIds.length>=2));
  assert.ok(refs.every(p=>p.sourceKind==='reference-catalogue')); // input not mutated
});

test('distinct near endpoints and off-band access feet are not silently merged', () => {
  const bands = [{id:'equator',gHat:C.Z,fullIndices:[0,0,1]}];
  const target = C.unit([1,5e-9,0]);
  const route = C.planBandRoute([1,0,0],target,bands);
  assert.equal(route.status,'ok');
  near(route.totalAngle,5e-9,1e-14);
  const from = C.unit([1,0,5e-9]);
  const access = C.planBandRoute(from,[0,1,0],bands,{allowAccess:true});
  assert.equal(access.status,'ok');
  near(access.accessAngle,5e-9,1e-14);
  for(const path of [route,access]) for(const f of [0,.5,1]){
    const {R,s} = C.evaluateRoute(path,C.orientationFor(path.from),f);
    vec(C.mv(R,s),C.Z);
  }
});

test('342 signed HCP candidates: independent d, parity and structure factors at two metrics', () => {
  for (const [ca, a] of [[Math.sqrt(8/3), 1], [1.587, 2.95]]) {
    let count = 0;
    for (let h=-3; h<=3; h++) for (let k=-3; k<=3; k++) for (let l=-3; l<=3; l++) {
      if (!(h || k || l)) continue;
      const r = C.reflection('HCP', [h,k,-h-k,l], ca, a);
      const odd = Math.abs(l%2), samePhase = (2*h+k)%3 === 0;
      const expected = samePhase ? (odd ? 0 : 4) : (odd ? 3 : 1);
      assert.equal(r.allowed, expected !== 0);
      near(r.factor, expected);
      near(r.d, a/Math.sqrt(4*(h*h+h*k+k*k)/3 + l*l/(ca*ca)));
      assert.equal(r.dUnit, a===1?'relative a':'same units as a');
      count++;
    }
    assert.equal(count,342);
  }
});

test('mixed-order centreline metadata follows the allowed representative in either input order', () => {
  for (const [crystal, first, expected] of [
    ['HCP', [0,0,0,1], [0,0,0,2]],
    ['FCC', [1,1,0], [2,2,0]],
    ['BCC', [1,1,1], [2,2,2]],
    ['FCC', [3,3,3], [1,1,1]]
  ]) {
    const families = [first,expected].map((indices,i) => ({
      indices, id:indices.join(','), label:'{'+indices.join(' ')+'}', category:'family-'+i
    }));
    for (const list of [families, families.slice().reverse()]) {
      const bands = C.buildBands(crystal,C.IDEAL_CA,undefined,list);
      assert(bands.length > 0);
      for (const band of bands) {
        assert.equal(band.familyId,families[1].id);
        assert.equal(band.familyLabel,families[1].label);
        assert.equal(band.category,families[1].category);
        assert.equal(band.reflections.length,4);
        assert.equal(band.label,C.formatIndices(band.representativeAllowedReflection.fullIndices,true));
      }
    }
  }
});

test('a barely off-band endpoint above its foot requires explicit access and never a full turn', () => {
  for (const n of [C.Z,C.unit([1,1,1])]) {
    const bands=[{id:'one',gHat:n}];
    const axis=C.orthogonalBasis(n)[0];
    for(const delta of [1e-11, 5e-10, 5e-9]){
      const ray=C.unit(C.add(axis,C.scale(n,delta)));
      assert.equal(C.planBandRoute(ray,axis,bands).status,'no-connection');
      const path=C.planBandRoute(ray,axis,bands,{allowAccess:true});
      assert.equal(path.status,'ok');
      near(path.totalAngle,delta,1e-14);
      near(path.accessAngle,delta,1e-14);
      for(const f of [0,.5,1]){
        const v=C.evaluateRoute(path,C.orientationFor(ray),f);
        vec(C.mv(v.R,v.s),C.Z,1e-13);
      }
    }
  }
});
