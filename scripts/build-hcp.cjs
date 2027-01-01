// Adapted from the recovered HCP-only pack builder; never rebuild FCC/BCC resources.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),sharp=require('sharp');
const root=path.resolve(__dirname,'..'),model=require('./hcp-geometry.cjs').build();
fs.mkdirSync(path.join(root,'assets/hcp'),{recursive:true});
const job=path.join(root,'assets/hcp/geometry.json');
fs.writeFileSync(job,JSON.stringify(model)+'\n');
const run=cp.spawnSync(process.env.KIKUCHI_PYTHON||'python3',[path.join(__dirname,'render-hcp.py'),job],{stdio:'inherit'});
if(run.status!==0)process.exit(run.status||1);
require('./build-hcp-labels.cjs');
(async()=>{
 const target=path.join(root,'assets/lite/hcp');fs.mkdirSync(target,{recursive:true});
 const set={atlas:'assets/lite/hcp/atlas.webp',fallback:'assets/lite/hcp/atlas.jpg',faces:[]},layers=[];
 for(const face of model.faces){
  const i=face.id,stem='face-'+String(i).padStart(2,'0'),fallback=face.images.HCP_original,input=path.join(root,fallback),detail='assets/lite/hcp/'+stem+'.webp';
  const size=await sharp(input).metadata();
  await sharp(input).webp({lossless:true,effort:6}).toFile(path.join(root,detail));
  const before=await sharp(input).ensureAlpha().raw().toBuffer(),after=await sharp(path.join(root,detail)).ensureAlpha().raw().toBuffer();
  for(let p=0;p<before.length;p+=4)if(before[p+3]!==after[p+3]||(before[p+3]&&(before[p]!==after[p]||before[p+1]!==after[p+1]||before[p+2]!==after[p+2])))throw Error('Lossless detail mismatch');
  const {data,info}=await sharp(input).resize({width:256,height:256,fit:'inside'}).png().toBuffer({resolveWithObject:true});
  const x=i%4*260+2,y=Math.floor(i/4)*260+2;
  layers.push({input:data,left:x,top:y});set.faces.push({rect:[x,y,info.width,info.height],size:[size.width,size.height],detail,fallback});
 }
 const atlas=sharp({create:{width:1040,height:1820,channels:4,background:'#fff'}}).composite(layers);
 await atlas.clone().webp({lossless:true,effort:6}).toFile(path.join(root,set.atlas));
 await atlas.clone().flatten({background:'#fff'}).jpeg({quality:94,chromaSubsampling:'4:4:4'}).toFile(path.join(root,set.fallback));
 const runtime={...model,faces:model.faces.map(({lines,labels,...f})=>f)};
 delete runtime.bands;delete runtime.families;
 fs.writeFileSync(path.join(root,'model-hcp.js'),'// Generated static HCP atlas; see README.md.\nwindow.KIKUCHI_HCP = '+JSON.stringify(runtime)+';\nwindow.KIKUCHI_LITE.sets.HCP_original = '+JSON.stringify(set)+';\n');
 const metrics={atlasBytes:fs.statSync(path.join(root,set.atlas)).size,maxDecodedBytes:1040*1820*4+Math.max(...set.faces.map(f=>f.size[0]*f.size[1]*4)),detailBytes:set.faces.reduce((n,f)=>n+fs.statSync(path.join(root,f.detail)).size,0),...model.validation};
 fs.writeFileSync(path.join(root,'assets/hcp/validation.json'),JSON.stringify(metrics,null,2)+'\n');
 console.log(JSON.stringify(metrics,null,2));
})().catch(e=>{console.error(e);process.exitCode=1;});
