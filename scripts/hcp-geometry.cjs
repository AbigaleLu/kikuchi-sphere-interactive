// Geometry adapter for the existing static-face viewer. Scientific operations stay in science/.
const C=require('../science/core.js'), A=require('../science/atlas.js');
const families=[
 [[0,0,0,2],'#176D93','basal',''],
 [[1,0,-1,0],'#02987D','prism',''],
 [[1,1,-2,0],'#DC9421','prism',''],
 [[1,0,-1,1],'#BD5D70','pyramid',''],
 [[1,0,-1,2],'#739FD0','pyramid','12 7'],
 [[1,1,-2,2],'#8A72AE','pyramid','12 7']
].map(([indices,color,category,dash])=>({id:indices.join(','),indices,label:C.formatIndices(indices,true).replace('(','{').replace(')','}'),color,category,dash}));
const label = indices => C.overbarIndices(indices).replace(/ /g, '');
function build(){
 const atlas=A.buildHCPAtlas(),bands=C.buildBands('HCP',C.IDEAL_CA,undefined,families),segments=A.centrelineSegments(atlas,bands);
 const zones=new Map();
 for(let i=0;i<bands.length;i++)for(let j=i+1;j<bands.length;j++){
  const d=C.zoneFromPlanes4(bands[i].fullIndices,bands[j].fullIndices);
  if(!d || Math.max(...d.map(Math.abs))>3)continue;
  for(const sign of [1,-1]){const indices=d.map(x=>sign*x||0);zones.set(indices.join(','),{indices,vector:C.unit(C.direction4(indices))});}
 }
 for(const z of zones.values())z.crossings=bands.filter(b=>Math.abs(C.dot(b.gHat,z.vector))<1e-9).length;
 const ppu=680;
 const faces=atlas.faces.map((f,id)=>{
  const u=Math.abs(f.normal[2])>.999?[1,0,0]:C.unit(C.cross(C.Z,f.normal)),v=C.cross(f.normal,u);
  const local=p=>[C.dot(C.sub(p,f.projectionCenter),u),C.dot(C.sub(p,f.projectionCenter),v)];
  const xy=f.vertices.map(local);
  const size=[0,1].map(k=>2*Math.ceil(Math.max(...xy.map(p=>Math.abs(p[k])))*ppu+8));
  const pixel=p=>{const a=local(p);return [size[0]/2+a[0]*ppu,size[1]/2-a[1]*ppu];};
  const candidates=[];
  for(const z of zones.values()){
   const hit=A.radialMap(atlas,z.vector);
   if(hit.faceIds.includes(f.id))candidates.push({...z,xy:pixel(hit.point),primary:z.indices.join(',')===f.referenceDirection.join(',')});
  }
  if(!candidates.some(z=>z.primary))candidates.push({indices:f.referenceDirection,vector:f.normal,xy:size.map(x=>x/2),primary:true,crossings:0});
  candidates.sort((a,b)=>Number(b.primary)-Number(a.primary)||b.crossings-a.crossings||a.indices.join(',').localeCompare(b.indices.join(',')));
  return {id,atlasId:f.id,vertices:f.vertices,normal:f.normal,center:f.centroid,projectionCenter:f.projectionCenter,
   hkl:f.referenceDirection,direction:f.normal,label:label(f.referenceDirection),size,imagePolygon:f.vertices.map(pixel),
   pixelCenter:size.map(x=>x/2),images:{HCP_original:'assets/hcp/face-'+String(id).padStart(2,'0')+'.png'},textDirections:{HCP:[1,0]},
   lines:segments.filter(s=>s.faceId===f.id).map(s=>{const b=bands.find(b=>b.id===s.bandId),family=families.find(f=>f.id===b.familyId);return {points:[s.from,s.to].map(pixel),color:family.color,dash:family.dash,bandId:b.id};}),
   labels:candidates.map(z=>({indices:z.indices,label:label(z.indices),xy:z.xy,primary:z.primary,crossings:z.crossings}))
  };
 });
 const mapping=A.comparisonMapping();
 // Serialize the existing fixed proper rotation in the viewer's [x,y,z,w] format.
 const mappingQ=A.frameQuaternion(mapping.M);
 const pairs=[
  {id:'normal',FCC:{indices:[1,1,1],vector:C.unit([1,1,1]),label:'[111]'},HCP:{indices:[0,0,0,1],vector:C.Z,label:'[0001]'}},
  {id:'dense',FCC:{indices:[1,-1,0],vector:C.unit([1,-1,0]),label:label([1,-1,0])},HCP:{indices:[1,1,-2,0],vector:C.unit(C.direction4([1,1,-2,0])),label:label([1,1,-2,0])}}
 ];
 const presets=[[0,0,0,1],[1,1,-2,0],[1,0,-1,0],[1,0,-1,1]].map(indices=>({indices,vector:C.unit(C.direction4(indices)),label:label(indices)}));
 return {schema:'hcp-lite-atlas-v1',cOverA:C.IDEAL_CA,families,bands,faces,legends:{HCP:families},presets,
  comparison:{relation:mapping.relation,quaternionFtoH:mappingQ,pairs},
  validation:{...atlas.validation,centerlines:bands.length,segments:segments.length,zoneCount:zones.size,coordinateConvention:'Active crystal-to-view; a1=(1,0,0), a2=(-1/2,sqrt(3)/2,0), c=+Z. Carrier normals follow direct directions, not reciprocal hkil.'}};
}
module.exports={build,families};
