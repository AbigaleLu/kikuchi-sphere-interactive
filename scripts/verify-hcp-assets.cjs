const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),C=require('../science/core.js'),A=require('../science/atlas.js');
const G=require('../assets/hcp/geometry.json'),labels=require('../assets/hcp/labels.json');
test('single explicit six-family definition yields all 25 allowed centreline classes',()=>{
 assert.equal(C.buildBands('HCP').length,19);assert.equal(G.bands.length,25);
 assert.deepEqual(G.families.map(f=>G.bands.filter(b=>b.familyId===f.id).length),[1,3,3,6,6,6]);
 assert(G.bands.every(b=>b.representativeAllowedReflection.allowed));
 const basal=G.bands.find(b=>b.familyId==='0,0,0,2');assert.deepEqual(basal.representativeAllowedReflection.fullIndices,[0,0,0,2]);
 assert(!C.reflection('HCP',[0,0,0,1]).allowed);
});
test('all 26 rendered primary labels are centred, retained and identically ranked',()=>{
 assert.equal(labels.length,26);assert.equal(new Set(G.faces.map(f=>f.hkl.join(','))).size,26);
 for(const f of G.faces){const main=labels[f.id].labels.filter(l=>l.primary);assert.equal(main.length,1);
  assert.deepEqual(main[0].indices,f.hkl);assert.equal(main[0].fontSize,56);
  assert.deepEqual(main[0].xy,f.pixelCenter);assert.deepEqual(f.pixelCenter,f.size.map(x=>x/2));
  assert(C.norm(C.sub(f.normal,C.unit(C.direction4(f.hkl))))<1e-12);
 }
});
test('actual texture line endpoints map back to reciprocal planes and share facet edges',()=>{
 const atlas=A.buildHCPAtlas();let count=0;
 for(const f of G.faces){const u=Math.abs(f.normal[2])>.999?[1,0,0]:C.unit(C.cross(C.Z,f.normal)),v=C.cross(f.normal,u);
  for(const l of f.lines){const band=G.bands.find(b=>b.id===l.bandId);count++;
   for(const xy of l.points){const p=C.add(f.projectionCenter,C.add(C.scale(u,(xy[0]-f.size[0]/2)/680),C.scale(v,(f.size[1]/2-xy[1])/680)));
    assert(Math.abs(C.dot(band.gHat,p))<1e-10);assert(Math.abs(C.dot(f.normal,p)-1)<1e-10);
    assert(A.radialMap(atlas,p).faceIds.length>=2);
   }
  }
 }
 assert.equal(count,G.validation.segments);
});
test('generated assets are reproducible and respect the existing decoded texture budget',()=>{
 assert.equal(JSON.stringify(require('./hcp-geometry.cjs').build()),JSON.stringify(G));
 assert(require('../assets/hcp/validation.json').maxDecodedBytes<10000000);
 for(const f of G.faces)assert(fs.statSync(path.join(root,f.images.HCP_original)).size>0);
});
