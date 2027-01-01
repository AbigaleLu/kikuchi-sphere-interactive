/* Linked structure geometry. All sites, direct/reciprocal bases and indices come
 * from the existing scientific core. Matrices act on column vectors, C -> view.
 * This module has no DOM, textures, independently controlled camera or atom art. */
(function(root,factory){
  const api=factory(typeof module==='object'&&module.exports?require('./core.js'):root.KikuchiCore);
  if(typeof module==='object'&&module.exports)module.exports=api;else root.KikuchiStructure=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(C){
  'use strict';
  const {add,sub,scale,dot,cross,norm,unit,mv,transpose}=C;
  // Accommodates the existing six-decimal share quaternion; never snaps R.
  const ALIGN_EPS=1e-5,POINT_EPS=1e-8,COLUMN_EPS=1e-5;
  const label=(indices,plane=false)=>C.overbarIndices(indices,plane).replace(/ /g,'');
  function quaternionMatrix(value){
    if(!Array.isArray(value)||value.length!==4||!value.every(Number.isFinite))throw Error('Invalid crystal-to-view quaternion');
    const length=Math.hypot(...value);
    if(!Number.isFinite(length)||length<1e-12)throw Error('Invalid crystal-to-view quaternion');
    const [x,y,z,w]=value.map(v=>v/length);
    return [[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],
      [2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],
      [2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]];
  }
  function lattice(crystal,ca=C.IDEAL_CA){
    if(!C.SITES[crystal])throw Error('Unknown structure');
    C.metric(1,ca);
    return {A:crystal==='HCP'?C.bases(ca).A:C.I3,basis:C.SITES[crystal]};
  }
  function periodicAtoms(crystal,minimum,maximum,ca=C.IDEAL_CA){
    const {A,basis}=lattice(crystal,ca),atoms=[];
    for(let i=Math.floor(minimum[0])-1;i<=Math.ceil(maximum[0]);i++)
      for(let j=Math.floor(minimum[1])-1;j<=Math.ceil(maximum[1]);j++)
        for(let k=Math.floor(minimum[2])-1;k<=Math.ceil(maximum[2]);k++)
          basis.forEach((b,site)=>{
            const fractional=add([i,j,k],b);
            if(fractional.every((v,n)=>v>=minimum[n]-POINT_EPS&&v<=maximum[n]+POINT_EPS))
              // Lattice identity is independent of the camera, crop ordering
              // and c/a; a changed metric moves a site without renaming it.
              atoms.push({id:`${i}:${j}:${k}:${site}`,fractional,position:mv(A,fractional),site});
          });
    return atoms;
  }
  function structure(crystal,ca=C.IDEAL_CA){
    if(crystal==='HCP'){
      const {A}=lattice(crystal,ca);
      // Six-sided display region contains THREE primitive hexagonal cells.
      // The unchanged core basis (0,0,0),(2/3,1/3,1/2) gives A-B-A layers.
      // This is a finite lattice crop, not a claim that the hexagonal prism
      // is a primitive cell or that its 17 boundary sites count as 17/cell.
      const ring=[[1,0],[1,1],[0,1],[-1,0],[-1,-1],[0,-1]],vertices=[];
      for(const z of [0,1])for(const [u,v] of ring)vertices.push(mv(A,[u,v,z]));
      const edges=[];
      for(let i=0;i<6;i++)edges.push([i,(i+1)%6],[i+6,(i+1)%6+6],[i,i+6]);
      const atoms=periodicAtoms(crystal,[-1,-1,0],[1,1,1],ca).filter(a=>Math.abs(a.fractional[0]-a.fractional[1])<=1+POINT_EPS);
      return {crystal,ca,atoms,vertices,edges,center:[0,0,ca/2],extent:Math.hypot(1,ca/2),description:'六方棱柱区域 · A–B–A 三层'};
    }
    if(!['FCC','BCC'].includes(crystal))throw Error('Structure not implemented');
    const atoms=periodicAtoms(crystal,[-1,-1,-1],[1,1,1],ca),vertices=[];
    for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1])vertices.push([x,y,z]);
    const edges=[];
    for(let i=0;i<vertices.length;i++)for(let j=i+1;j<vertices.length;j++)
      if(vertices[i].filter((v,k)=>v!==vertices[j][k]).length===1)edges.push([i,j]);
    return {crystal,ca,atoms,vertices,edges,center:[0,0,0],extent:Math.sqrt(3),description:'2×2×2 常规晶胞'};
  }
  const PLANE_SEEDS={FCC:[[0,0,1],[1,1,0],[1,1,1]],BCC:[[0,0,1],[1,1,0],[1,1,1]],
    HCP:[[0,0,0,1],[1,0,-1,0],[1,1,-2,0],[1,0,-1,1],[1,0,-1,2],[1,1,-2,2]]};
  function planeSection(geometry,g,offset){
    const points=[];
    const put=p=>{if(!points.some(q=>norm(sub(p,q))<POINT_EPS))points.push(p);};
    for(const [i,j] of geometry.edges){
      const a=geometry.vertices[i],b=geometry.vertices[j],da=dot(g,a)-offset,db=dot(g,b)-offset;
      if(Math.abs(da)<POINT_EPS)put(a);
      if(Math.abs(db)<POINT_EPS)put(b);
      if(da*db<0)put(add(a,scale(sub(b,a),da/(da-db))));
    }
    if(points.length<3)return [];
    const center=scale(points.reduce(add,[0,0,0]),1/points.length),[u,v]=C.orthogonalBasis(g);
    points.sort((a,b)=>Math.atan2(dot(sub(a,center),v),dot(sub(a,center),u))-Math.atan2(dot(sub(b,center),v),dot(sub(b,center),u)));
    return points;
  }
  // Camera rotation never changes the signed plane normals of a display
  // region. A new lattice (including a different c/a) gets a separate table.
  const normalsByGeometry=new WeakMap();
  function highlightPlane(geometry,axis){
    let table=normalsByGeometry.get(geometry);
    if(!table){
      table=PLANE_SEEDS[geometry.crystal].flatMap(seed=>
        C.planeFamily(geometry.crystal,seed).map(indices=>{
          const g=C.plane(geometry.crystal,indices,geometry.ca);
          return {indices,g,normal:unit(g),seed};
        }));
      normalsByGeometry.set(geometry,table);
    }
    for(const {indices,g,normal,seed} of table){
      if(dot(normal,axis)<=0||norm(cross(normal,axis))>ALIGN_EPS)continue;
      // g.r=m is a real member of the geometric plane family, not a claim
      // that the corresponding diffraction reflection is allowed.
      const offset=Math.round(dot(g,geometry.center)),polygon=planeSection(geometry,g,offset);
      if(polygon.length)return {indices,g,normal,offset,polygon,family:seed};
    }
    return null;
  }
  const sameProjection=(a,b)=>Math.hypot(a.view[0]-b.view[0],a.view[1]-b.view[1])<COLUMN_EPS;
  function projectedColumns(atoms){
    const columns=[];
    for(const atom of atoms){
      // Only the display column count groups differences below 1e-5 a, so
      // six-decimal share q does not split coincident columns. Every atom's
      // position/view is retained exactly; neither atoms nor R are snapped.
      // Tolerance is not transitive. All pairs must also pass the tracking test.
      let column=columns.find(c=>c.atoms.every(a=>sameProjection(a,atom)));
      if(!column){column={view:atom.view.slice(),atoms:[]};columns.push(column);}
      column.atoms.push(atom);
      if(atom.view[2]>column.view[2])column.view=atom.view.slice();
    }
    return columns.sort((a,b)=>a.view[2]-b.view[2]);
  }
  function scene(state,geometry=structure(state.crystal,state.cOverA)){
    const R=quaternionMatrix(state.quaternion),viewAxis=C.currentDirection(R);
    const project=p=>mv(R,sub(p,geometry.center));
    const atoms=geometry.atoms.map(a=>({...a,view:project(a.position)})).sort((a,b)=>a.view[2]-b.view[2]);
    const selectedIndices=state.selectedFace?state.selectedFace.indices:null;
    const candidates=[...(selectedIndices?[selectedIndices]:[]),...(state.referenceDirections||[])];
    const aligned=indices=>{const d=unit(C.direction(state.crystal,indices,geometry.ca));return dot(d,viewAxis)>0&&norm(cross(d,viewAxis))<=ALIGN_EPS;};
    const directionIndices=candidates.find(aligned)||null;
    const selectedAngle=selectedIndices?C.angle(C.direction(state.crystal,selectedIndices,geometry.ca),viewAxis):null;
    const plane=highlightPlane(geometry,viewAxis);
    return {crystal:state.crystal,ca:geometry.ca,R,viewAxis,geometry,atoms,columns:projectedColumns(atoms),
      vertices:geometry.vertices.map(project),plane:plane?{...plane,view:plane.polygon.map(project)}:null,
      directionIndices,selectedIndices,selectedAngle,comparison:state.comparison||null};
  }
  function captureReference(scene){
    if(!scene.directionIndices)return null;
    const indices=scene.directionIndices.slice();
    // Capture the exact direct-space direction, not the approximately aligned
    // view axis. An HCP direction does not imply the same-index plane.
    const axis=unit(C.direction(scene.crystal,indices,scene.ca));
    const plane=scene.plane?{indices:scene.plane.indices.slice(),offset:scene.plane.offset}:null;
    return {crystal:scene.crystal,ca:scene.ca,indices,axis,plane};
  }
  const sameMetric=(scene,saved)=>Boolean(saved&&saved.crystal===scene.crystal&&saved.ca===scene.ca);
  function referenceView(scene,reference){
    if(!sameMetric(scene,reference))return null;
    const axis=mv(scene.R,unit(reference.axis));
    let plane=null;
    if(reference.plane){
      const indices=reference.plane.indices.slice(),offset=reference.plane.offset;
      const g=C.plane(scene.crystal,indices,scene.ca),polygon=planeSection(scene.geometry,g,offset);
      if(polygon.length)plane={indices,g,normal:unit(g),offset,polygon,
        view:polygon.map(p=>mv(scene.R,sub(p,scene.geometry.center)))};
    }
    return {indices:reference.indices.slice(),axis,angle:C.angle(reference.axis,scene.viewAxis),plane};
  }
  function captureColumn(scene,column){
    if(!column||!column.atoms.length)return null;
    // +view.z is the near side. This order defines persistent labels; later
    // rotations may reverse depths but must not reverse atom identities.
    const ids=column.atoms.slice().sort((a,b)=>b.view[2]-a.view[2]||a.id.localeCompare(b.id)).map(a=>a.id);
    return {crystal:scene.crystal,ca:scene.ca,ids};
  }
  function columnView(scene,selection){
    if(!sameMetric(scene,selection)||!Array.isArray(selection.ids)||!selection.ids.length)return null;
    const byId=new Map(scene.atoms.map(atom=>[atom.id,atom])),atoms=selection.ids.map(id=>byId.get(id));
    if(atoms.some(atom=>!atom))return null;
    const coincident=atoms.every((a,i)=>atoms.slice(i+1).every(b=>sameProjection(a,b)));
    return {atoms,coincident};
  }
  return {ALIGN_EPS,POINT_EPS,COLUMN_EPS,label,quaternionMatrix,lattice,periodicAtoms,structure,planeSection,highlightPlane,projectedColumns,scene,
    captureReference,referenceView,captureColumn,columnView};
});
