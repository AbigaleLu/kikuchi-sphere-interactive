const test=require('node:test'),assert=require('node:assert/strict');
const C=require('../science/core.js'),S=require('../science/crystal-structure.js');
const near=(a,b,eps=1e-10)=>assert(Math.abs(a-b)<eps,`${a} != ${b}`);
const vectorNear=(a,b,eps)=>a.forEach((v,i)=>near(v,b[i],eps));
function projected(v,s){return C.sub(v,C.scale(C.unit(s),C.dot(v,C.unit(s))));}
function qFor(s){
  s=C.unit(s);const angle=C.angle(s,C.Z),axis=C.cross(s,C.Z);
  if(C.norm(axis)<1e-12)return s[2]>0?[0,0,0,1]:[1,0,0,0];
  return [...C.scale(C.unit(axis),Math.sin(angle/2)),Math.cos(angle/2)];
}
function neighborCheck(crystal,distance,count,ca=C.IDEAL_CA){
  const points=S.periodicAtoms(crystal,[-2,-2,-2],[2,2,2],ca);
  const distances=points.map(a=>C.norm(a.position)).filter(n=>n>1e-8).sort((a,b)=>a-b);
  near(distances[0],distance);assert.equal(distances.filter(d=>Math.abs(d-distance)<1e-8).length,count);
}
test('FCC sites are generated from the existing conventional basis, with 12 correct nearest neighbors',()=>{
  assert.equal(S.lattice('FCC').basis,C.SITES.FCC);
  const m=S.structure('FCC');assert.equal(m.atoms.length,63);assert.equal(m.edges.length,12);
  assert.equal(new Set(m.atoms.map(a=>a.position.join(','))).size,63);
  neighborCheck('FCC',1/Math.sqrt(2),12);
});
test('FCC [001] projected translations are square; [111] are a triangular close-packed column net',()=>{
  for(const [s,length,product] of [[[0,0,1],.5,0],[[1,1,1],1/Math.sqrt(6),-1/12]]){
    const a=projected([.5,0,.5],s),b=projected([0,.5,.5],s);
    near(C.norm(a),length);near(C.norm(b),length);near(C.dot(a,b),product);
  }
});
test('FCC [110] has rectangular repeats and the calculated half/half projected site',()=>{
  const s=[1,1,0],a=projected([.5,-.5,0],s),b=projected([0,0,1],s);
  near(C.norm(a),1/Math.sqrt(2));near(C.norm(b),1);near(C.dot(a,b),0);
  vectorNear(projected([.5,0,.5],s),C.scale(C.add(a,b),.5));
});
test('quaternion conversion retains the full rotation and inverse view axis',()=>{
  for(let i=0;i<40;i++){
    const q=[Math.sin(i+.2),Math.cos(i*.3),Math.sin(i*.7),Math.cos(i+.1)],R=S.quaternionMatrix(q);
    near(C.determinant(R),1);vectorNear(C.mv(R,C.currentDirection(R)),[0,0,1]);
    const p=[.13,-.27,.82],v=C.mv(R,p);near(C.norm(v),C.norm(p));
  }
  assert.throws(()=>S.quaternionMatrix([0,0,0,0]));
  assert.throws(()=>S.quaternionMatrix([1e308,1e308,1e308,1e308]));
});
test('FCC geometric highlighted planes are actually normal to the view, including extinct (001)',()=>{
  const m=S.structure('FCC');
  for(const s of [[0,0,1],[1,1,0],[1,1,1]]){
    const plane=S.highlightPlane(m,C.unit(s));assert(plane);
    near(C.norm(C.cross(plane.normal,C.unit(s))),0);
    plane.polygon.forEach(p=>near(C.dot(plane.g,p),plane.offset));
  }
  assert.equal(C.reflection('FCC',[0,0,1]).allowed,false);
  assert.equal(S.highlightPlane(m,C.unit([.1,.3,.8])),null);
});
test('BCC uses the body-center basis and has 8 nearest neighbors at sqrt(3)/2',()=>{
  assert.equal(S.lattice('BCC').basis,C.SITES.BCC);
  assert.equal(S.structure('BCC').atoms.length,35);
  neighborCheck('BCC',Math.sqrt(3)/2,8);
});
test('BCC [001], [111] and [110] projections satisfy analytical square/triangular/rectangular relations',()=>{
  vectorNear(projected([.5,.5,.5],[0,0,1]),[.5,.5,0]);
  vectorNear(projected([.5,.5,.5],[1,1,1]),[0,0,0]);
  const a=projected([1,0,0],[1,1,1]),b=projected([0,1,0],[1,1,1]);
  near(C.norm(a),Math.sqrt(2/3));near(C.dot(a,b),-1/3);
  const c=projected([1,0,0],[1,1,0]),d=projected([.5,.5,.5],[1,1,0]);
  near(C.norm(c),1/Math.sqrt(2));near(C.norm(d),.5);near(C.dot(c,d),0);
});
test('HCP retains the core two-atom hexagonal basis, ideal c/a and correct 12-neighbor shell',()=>{
  assert.equal(S.lattice('HCP').basis,C.SITES.HCP);
  const m=S.structure('HCP');assert.equal(m.atoms.length,17);assert.equal(m.edges.length,18);
  assert.equal(m.atoms.filter(a=>a.site===1).length,3);
  vectorNear(C.mv(S.lattice('HCP').A,[2/3,1/3,1/2]),[.5,Math.sqrt(3)/6,C.IDEAL_CA/2]);
  neighborCheck('HCP',1,12);
});
test('HCP direct four-index directions and reciprocal plane normals use distinct c/a metrics',()=>{
  for(const ca of [1.2,C.IDEAL_CA,1.9]){
    vectorNear(C.direction4([1,0,-1,1],ca),[1.5,Math.sqrt(3)/2,ca]);
    vectorNear(C.plane4([1,0,-1,1],ca),[1,1/Math.sqrt(3),1/ca]);
    near(S.structure('HCP',ca).atoms.find(a=>a.site===1).position[2],ca/2);
  }
  near(C.angle(C.direction4([1,0,-1,1]),C.plane4([1,0,-1,1]))*180/Math.PI,15.375503928680708);
  assert.throws(()=>C.direction4([1,1,1,0]));assert.throws(()=>C.plane4([1,1,1,0]));
});
test('HCP [0001] has separate triangular A/B nets, not a fabricated filled single layer',()=>{
  const m=S.structure('HCP'),scene=S.scene({crystal:'HCP',quaternion:[0,0,0,1]},m);
  assert.equal(scene.columns.length,10); // seven paired A columns + three B columns
  assert.equal(scene.columns.filter(c=>c.atoms.length===2).length,7);
  const a=C.mv(C.bases().A,[1,0,0]),b=C.mv(C.bases().A,[0,1,0]);
  near(C.norm(a),1);near(C.norm(b),1);near(C.dot(a,b),-.5);
  const B=C.mv(C.bases().A,[2/3,1/3,1/2]);near(C.norm(projected(B,C.Z)),1/Math.sqrt(3));
});
test('four HCP presets transform their true direct axis to +Z and have distinct pairwise projected distances',()=>{
  const indices=[[0,0,0,1],[1,1,-2,0],[1,0,-1,0],[1,0,-1,1]],signatures=[];
  for(const d of indices){
    const s=C.unit(C.direction4(d)),scene=S.scene({crystal:'HCP',quaternion:qFor(s),referenceDirections:indices});
    vectorNear(C.mv(scene.R,s),C.Z);assert.deepEqual(scene.directionIndices,d);
    // Rotation-invariant signatures of the finite, calculated projection.
    const distances=[];
    for(let i=0;i<scene.atoms.length;i++)for(let j=i+1;j<scene.atoms.length;j++)distances.push(Math.hypot(...C.sub(scene.atoms[i].view,scene.atoms[j].view).slice(0,2)));
    signatures.push(distances.sort((a,b)=>a-b).map(n=>n.toFixed(6)).join(','));
  }
  assert.equal(new Set(signatures).size,4);
});
test('HCP highlight rejects the misleading same-index pyramid and accepts only parallel reciprocal normals',()=>{
  const m=S.structure('HCP');
  for(const d of [[0,0,0,1],[1,0,-1,0],[1,1,-2,0]]){
    const p=S.highlightPlane(m,C.unit(C.direction4(d)));assert(p);assert.deepEqual(p.indices,d);
    p.polygon.forEach(v=>near(C.dot(p.g,v),p.offset));
  }
  assert.equal(S.highlightPlane(m,C.unit(C.direction4([1,0,-1,1]))),null);
  const p=S.highlightPlane(m,C.unit(C.plane4([1,0,-1,1])));assert(p);assert.deepEqual(p.indices,[1,0,-1,1]);
  p.polygon.forEach(v=>near(C.dot(p.g,v),p.offset));
  assert.equal(C.reflection('HCP',[0,0,0,1]).allowed,false);
});
test('selection is not a camera: off-axis selected face cannot overwrite exact viewing direction or R',()=>{
  const state={crystal:'HCP',quaternion:[0,0,0,1],selectedFace:{indices:[1,0,-1,1]},referenceDirections:[[0,0,0,1]]};
  const before=JSON.stringify(state),s=S.scene(state);
  assert.deepEqual(s.directionIndices,[0,0,0,1]);assert(s.selectedAngle>.5);assert.equal(JSON.stringify(state),before);
  const free=S.scene({...state,quaternion:[.1,.2,.3,.9]});assert.equal(free.directionIndices,null);assert.equal(free.plane,null);
  vectorNear(C.mv(free.R,free.viewAxis),C.Z);
});

test('scene projection itself preserves the analytical FCC/BCC column-net geometry',()=>{
  function displacement(crystal,axis,point){
    const scene=S.scene({crystal,quaternion:qFor(axis)});
    const at=p=>scene.atoms.find(a=>C.norm(C.sub(a.position,p))<1e-10).view;
    return C.sub(at(point),at([0,0,0])).slice(0,2);
  }
  for(const [axis,length,product] of [[[0,0,1],.5,0],[[1,1,1],1/Math.sqrt(6),-1/12]]){
    const a=displacement('FCC',axis,[.5,0,.5]),b=displacement('FCC',axis,[0,.5,.5]);
    near(C.norm(a),length);near(C.norm(b),length);near(C.dot(a,b),product);
  }
  vectorNear(displacement('BCC',[1,1,1],[.5,.5,.5]),[0,0]);
  const a=displacement('BCC',[1,1,0],[1,0,0]),b=displacement('BCC',[1,1,0],[.5,.5,.5]);
  near(C.norm(a),1/Math.sqrt(2));near(C.norm(b),.5);near(C.dot(a,b),0);
});

test('HCP finite region is bounded by its actual six faces and contains seven/three/seven A-B-A sites',()=>{
  for(const ca of [1.2,C.IDEAL_CA,1.9]){
    const m=S.structure('HCP',ca),layers=[[],[],[]];
    assert.equal(new Set(m.atoms.map(a=>a.position.map(x=>x.toFixed(10)).join(','))).size,17);
    m.atoms.forEach(a=>{
      const [u,v,w]=a.fractional;
      assert(Math.abs(u)<=1+1e-10&&Math.abs(v)<=1+1e-10&&Math.abs(u-v)<=1+1e-10);
      assert(w>=0&&w<=1);assert(C.norm(a.position.slice(0,2))<=1+1e-10);
      vectorNear(a.position,C.mv(C.bases(ca).A,a.fractional));
      layers[Math.round(w*2)].push(a);
    });
    assert.deepEqual(layers.map(a=>a.length),[7,3,7]);
    layers[0].forEach(a=>assert(layers[2].some(b=>C.norm(C.sub(C.sub(b.position,a.position),[0,0,ca]))<1e-10)));
    assert(layers[1].every(a=>a.site===1));
    near(m.center[2],ca/2);
  }
});

test('highlighted plane polygons retain the correct lattice offset after centering and projection',()=>{
  const cases=[['FCC',[1,1,1]],['BCC',[1,1,0]],['HCP',[0,0,0,1]],['HCP',[0,0,0,-1]],['HCP',[1,0,-1,0]],['HCP',[1,0,-1,1]],['HCP',[1,0,-1,2]],['HCP',[1,1,-2,2]]];
  for(const [crystal,indices] of cases)for(const ca of [1.2,C.IDEAL_CA,1.9]){
    const scene=S.scene({crystal,cOverA:ca,quaternion:qFor(C.plane(crystal,indices,ca))});
    const p=scene.plane;assert(p);assert(Number.isInteger(p.offset));
    const transformedNormal=C.mv(scene.R,p.g),centeredOffset=p.offset-C.dot(p.g,scene.geometry.center);
    assert(p.polygon.length>=3);
    p.polygon.forEach((point,i)=>{
      near(C.dot(p.g,point),p.offset);
      vectorNear(p.view[i],C.mv(scene.R,C.sub(point,scene.geometry.center)));
      near(C.dot(transformedNormal,p.view[i]),centeredOffset);
      near(p.view[i][2],centeredOffset/C.norm(p.g));
    });
    near(C.norm(C.cross(transformedNormal,C.Z)),0);
  }
});

test('plane clipping handles a coplanar boundary face but rejects outside/tangent-only intersections',()=>{
  const m=S.structure('FCC');
  assert.equal(S.planeSection(m,[0,0,1],1).length,4);
  assert.equal(S.planeSection(m,[0,0,1],2).length,0);
  assert.equal(S.planeSection(m,[1,1,1],3).length,0); // one vertex
  assert.equal(S.planeSection(m,[1,1,0],2).length,0); // one edge
  const hex=S.structure('HCP');
  assert.equal(S.planeSection(hex,[0,0,1],0).length,6);
  assert.equal(S.planeSection(hex,[0,0,1],C.IDEAL_CA).length,6);
});

test('signed direction members survive selection, while genuinely off-axis views acquire no nearest label',()=>{
  for(const [crystal,d] of [['FCC',[-1,-1,-1]],['BCC',[0,0,-1]],['HCP',[0,0,0,-1]],['HCP',[-1,0,1,-1]]]){
    const opposite=d.map(n=>-n),q=qFor(C.direction(crystal,d));
    const s=S.scene({crystal,quaternion:q,selectedFace:{indices:d},referenceDirections:[opposite]});
    assert.deepEqual(s.directionIndices,d);near(s.selectedAngle,0);
    const otherSign=S.scene({crystal,quaternion:q.map(n=>-n),selectedFace:{indices:d}});
    vectorNear(otherSign.viewAxis,s.viewAxis);s.atoms.forEach((a,i)=>vectorNear(otherSign.atoms[i].view,a.view));
    assert.equal(S.scene({crystal,quaternion:q,referenceDirections:[opposite]}).directionIndices,null);
  }
  const tilt=4*S.ALIGN_EPS,q=[Math.sin(tilt/2),0,0,Math.cos(tilt/2)];
  const s=S.scene({crystal:'FCC',quaternion:q,selectedFace:{indices:[0,0,1]},referenceDirections:[[0,0,1],[1,1,1]]});
  assert.equal(s.directionIndices,null);assert.equal(s.plane,null);near(s.selectedAngle,tilt);
});

test('six-decimal share rotations retain column multiplicities without snapping any atom coordinates',()=>{
  for(const [crystal,d] of [['FCC',[1,1,1]],['FCC',[1,1,0]],['BCC',[1,1,1]],['HCP',[1,1,-2,0]],['HCP',[1,0,-1,1]]]){
    const q=qFor(C.direction(crystal,d)),rounded=q.map(n=>Number(n.toFixed(6)));
    const exact=S.scene({crystal,quaternion:q,referenceDirections:[d]}),restored=S.scene({crystal,quaternion:rounded,referenceDirections:[d]});
    assert.equal(restored.columns.length,exact.columns.length);
    assert.deepEqual(restored.columns.map(c=>c.atoms.length).sort(),exact.columns.map(c=>c.atoms.length).sort());
    assert.deepEqual(restored.directionIndices,d);
    assert.equal(restored.columns.reduce((n,c)=>n+c.atoms.length,0),restored.atoms.length);
    restored.atoms.forEach(a=>vectorNear(a.view,C.mv(S.quaternionMatrix(rounded),C.sub(a.position,restored.geometry.center))));
  }
  const epsilon=S.COLUMN_EPS;assert(epsilon>0);
  const atoms=[{view:[0,0,-1]},{view:[epsilon/3,0,1]},{view:[2*epsilon,0,0]}];
  const columns=S.projectedColumns(atoms);
  assert.equal(columns.length,2);
  const paired=columns.find(c=>c.atoms.length===2);assert(paired);vectorNear(paired.view,atoms[1].view);
  // Basal A/B columns stay distinct: their physical lateral separation is 1/sqrt(3), not roundoff.
  assert.equal(S.scene({crystal:'HCP',quaternion:[0,0,0,1]}).columns.length,10);
});

test('locked references capture exact signed directions only at genuine alignment',()=>{
  for(const [crystal,indices] of [['FCC',[-1,-1,-1]],['BCC',[0,0,-1]],['HCP',[0,0,0,-1]],['HCP',[-1,0,1,-1]]]){
    const axis=C.unit(C.direction(crystal,indices));
    const s=S.scene({crystal,quaternion:qFor(axis).map(n=>Number(n.toFixed(6))),selectedFace:{indices}});
    const before=JSON.stringify(s),reference=S.captureReference(s);
    assert(reference);assert.deepEqual(reference.indices,indices);vectorNear(reference.axis,axis);
    assert.notEqual(reference.indices,s.directionIndices);
    assert.equal(JSON.stringify(s),before);
    const view=S.referenceView(s,reference);vectorNear(view.axis,C.mv(s.R,axis));near(view.angle,C.angle(axis,s.viewAxis));
    const opposite=S.scene({crystal,quaternion:qFor(C.scale(axis,-1))});
    near(S.referenceView(opposite,reference).angle,Math.PI);
    const free=S.scene({crystal,quaternion:[.2,.3,.1,.9],selectedFace:{indices}});
    assert.equal(free.directionIndices,null);assert.equal(S.captureReference(free),null);
  }
});

test('locked geometric planes retain their signed member and offset through arbitrary full rotations',()=>{
  const cases=[['FCC',[1,1,1]],['BCC',[-1,-1,0]],['HCP',[0,0,0,1]],['HCP',[0,0,0,-1]],['HCP',[1,0,-1,0]]];
  for(const [crystal,indices] of cases)for(const ca of [1.2,C.IDEAL_CA,1.9]){
    const initial=S.scene({crystal,cOverA:ca,quaternion:qFor(C.direction(crystal,indices,ca)),referenceDirections:[indices]});
    const reference=S.captureReference(initial),saved=JSON.stringify(reference);assert(reference.plane);
    assert.deepEqual(reference.plane,{indices:initial.plane.indices,offset:initial.plane.offset});
    for(const quaternion of [[.23,-.38,.17,.88],[.71,.14,-.43,.27]]){
      const current=S.scene({crystal,cOverA:ca,quaternion}),before=JSON.stringify(current);
      const locked=S.referenceView(current,reference),p=locked.plane;assert(p);
      assert.deepEqual(p.indices,reference.plane.indices);near(p.offset,reference.plane.offset);
      vectorNear(locked.axis,C.mv(current.R,C.unit(C.direction(crystal,indices,ca))));
      near(locked.angle,C.angle(reference.axis,current.viewAxis));
      vectorNear(p.g,C.plane(crystal,p.indices,ca));vectorNear(p.normal,C.unit(p.g));
      assert.deepEqual(p.polygon,S.planeSection(current.geometry,p.g,p.offset));
      p.polygon.forEach((point,i)=>{
        near(C.dot(p.g,point),p.offset);
        vectorNear(p.view[i],C.mv(current.R,C.sub(point,current.geometry.center)));
        near(C.dot(C.mv(current.R,p.g),p.view[i]),p.offset-C.dot(p.g,current.geometry.center));
      });
      assert.equal(JSON.stringify(current),before);assert.equal(JSON.stringify(reference),saved);
    }
  }
});

test('HCP pyramid direction locks keep the direct metric and never fabricate a same-index plane',()=>{
  const indices=[1,0,-1,1],ca=C.IDEAL_CA;
  const initial=S.scene({crystal:'HCP',cOverA:ca,quaternion:qFor(C.direction4(indices,ca)),referenceDirections:[indices]});
  const reference=S.captureReference(initial);assert(reference);assert.equal(reference.plane,null);
  vectorNear(reference.axis,C.unit(C.direction4(indices,ca)));
  assert(C.angle(reference.axis,C.plane4(indices,ca))>.25);
  // Even when the current view has a valid basal plane, the captured pyramid
  // direction keeps its own null plane instead of adopting the current one.
  const basal=S.scene({crystal:'HCP',cOverA:ca,quaternion:[0,0,0,1]});assert(basal.plane);
  const view=S.referenceView(basal,reference);assert.equal(view.plane,null);
  vectorNear(view.axis,C.mv(basal.R,reference.axis));near(view.angle,C.angle(reference.axis,C.Z));
  assert.equal(S.referenceView(S.scene({crystal:'HCP',cOverA:1.9,quaternion:[0,0,0,1]}),reference),null);
  assert.equal(S.referenceView(S.scene({crystal:'FCC',cOverA:ca,quaternion:[0,0,0,1]}),reference),null);
  assert.equal(S.referenceView(basal,null),null);
});

test('periodic atom identities survive crop enumeration, view-depth sorting and c/a changes',()=>{
  for(const crystal of ['FCC','BCC','HCP']){
    const geometry=S.structure(crystal),expanded=S.periodicAtoms(crystal,[-2,-2,-2],[2,2,2]);
    assert.equal(new Set(geometry.atoms.map(a=>a.id)).size,geometry.atoms.length);
    assert(geometry.atoms.every(a=>/^-?\d+:-?\d+:-?\d+:\d+$/.test(a.id)));
    const byId=new Map(expanded.map(a=>[a.id,a]));
    geometry.atoms.forEach(a=>{const other=byId.get(a.id);assert(other);vectorNear(other.position,a.position);vectorNear(other.fractional,a.fractional);assert.equal(other.site,a.site);});
    const changed=S.structure(crystal,1.9),changedById=new Map(changed.atoms.map(a=>[a.id,a]));
    assert.deepEqual([...changedById.keys()].sort(),geometry.atoms.map(a=>a.id).sort());
    geometry.atoms.forEach(a=>vectorNear(changedById.get(a.id).fractional,a.fractional));
    const current=S.scene({crystal,quaternion:[.2,.4,.1,.8]},geometry);
    current.atoms.forEach(a=>{vectorNear(a.position,byId.get(a.id).position);vectorNear(a.view,C.mv(current.R,C.sub(a.position,geometry.center)));});
  }
});

test('opened atom columns keep capture numbering and true depths while rotating into separate projections',()=>{
  for(const crystal of ['FCC','BCC','HCP']){
    const initial=S.scene({crystal,quaternion:[0,0,0,1]});
    const column=initial.columns.find(c=>c.atoms.length>1&&c.atoms.some(a=>C.norm(a.position)<1e-10));assert(column);
    const before=JSON.stringify(initial),selection=S.captureColumn(initial,column),saved=JSON.stringify(selection);
    const nearToFar=column.atoms.slice().sort((a,b)=>b.view[2]-a.view[2]);
    assert.deepEqual(selection.ids,nearToFar.map(a=>a.id));
    assert(S.columnView(initial,selection).coincident);
    // A 135-degree rotation separates the same sites on screen and reverses
    // their depth order. Number one remains the originally nearest atom.
    const theta=3*Math.PI/4,current=S.scene({crystal,quaternion:[0,Math.sin(theta/2),0,Math.cos(theta/2)]});
    const currentBefore=JSON.stringify(current),view=S.columnView(current,selection);
    assert.equal(view.coincident,false);assert.deepEqual(view.atoms.map(a=>a.id),selection.ids);
    assert(view.atoms[0].view[2]<view.atoms.at(-1).view[2]);
    view.atoms.forEach((a,i)=>{
      vectorNear(a.position,nearToFar[i].position);vectorNear(a.fractional,nearToFar[i].fractional);
      vectorNear(a.view,C.mv(current.R,C.sub(a.position,current.geometry.center)));
      assert.equal(a,current.atoms.find(other=>other.id===a.id));
    });
    assert.equal(JSON.stringify(initial),before);assert.equal(JSON.stringify(current),currentBefore);assert.equal(JSON.stringify(selection),saved);
    const reversed=S.scene({crystal,quaternion:[0,1,0,0]}),again=S.columnView(reversed,selection);
    assert(again.coincident);assert.deepEqual(again.atoms.map(a=>a.id),selection.ids);
    assert(again.atoms[0].view[2]<again.atoms.at(-1).view[2]);
    assert.deepEqual(S.columnView(initial,selection).atoms.map(a=>a.id),selection.ids);
  }
});

test('column tracking rejects other structures, metrics and missing sites without remapping IDs',()=>{
  const initial=S.scene({crystal:'HCP',quaternion:[0,0,0,1]});
  const selection=S.captureColumn(initial,initial.columns.find(c=>c.atoms.length>1));
  assert.equal(S.columnView(S.scene({crystal:'FCC',quaternion:[0,0,0,1]}),selection),null);
  assert.equal(S.columnView(S.scene({crystal:'HCP',cOverA:1.9,quaternion:[0,0,0,1]}),selection),null);
  assert.equal(S.columnView({...initial,atoms:initial.atoms.filter(a=>a.id!==selection.ids[0])},selection),null);
  assert.equal(S.columnView(initial,{...selection,ids:[...selection.ids,'missing']}),null);
  assert.equal(S.columnView(initial,null),null);assert.equal(S.captureColumn(initial,null),null);
  const atom=initial.atoms[0];assert(S.columnView(initial,S.captureColumn(initial,{atoms:[atom]})).coincident);
});
