const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {createCanvas,Image,Path2D,DOMMatrix}=require('@napi-rs/canvas');
const root=path.resolve(__dirname,'..'),output=path.join(root,'validation/lite');fs.mkdirSync(output,{recursive:true});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn){for(let i=0;i<300;i++){if(fn())return;await sleep(10);}throw new Error('Timed out waiting for viewer state');}
function harness(options={}){
 const elements={},docEvents={},winEvents={},frames=new Map(),requests=[],active=new Set(),blobs=new Map();
 let id=0,aborted=0,closed=0,draws=0,clipboard='';
 const bounds={left:0,top:0,width:options.width||390,height:options.height||480};
 const previewTransforms=[],structureCalls=[];
 const surfaces={viewer:createCanvas(bounds.width,bounds.height),'face-preview':createCanvas(512,512),'crystal-view':createCanvas(560,480)};
 const faults=new Set();
 class Element{
  constructor(tagName='div'){
   this.tagName=tagName.toUpperCase();this.handlers={};this.children=[];this.dataset={};this.style={};this.hidden=false;
   const classes=new Set();this.classList={add:(...names)=>names.forEach(name=>classes.add(name)),remove:(...names)=>names.forEach(name=>classes.delete(name)),contains:name=>classes.has(name),toggle:(name,force)=>{const present=force===undefined?!classes.has(name):force;present?classes.add(name):classes.delete(name);return present;}};
  }
  addEventListener(k,fn){this.handlers[k]=fn;}setAttribute(k,v){this[k]=String(v);}getAttribute(k){return this[k]===undefined?null:this[k];}removeAttribute(k){delete this[k];}
  append(...items){for(const item of items){if(item.parentElement)item.parentElement.children=item.parentElement.children.filter(child=>child!==item);item.parentElement=this;this.children.push(item);}}replaceChildren(...items){for(const item of this.children)item.parentElement=null;this.children=[];this.append(...items);}
  getBoundingClientRect(){return bounds;}focus(){}select(){}setPointerCapture(){}
 }
 const el=id=>elements[id]||(elements[id]=new Element());
 for(const [id,surface]of Object.entries(surfaces)){
  const native=surface.getContext('2d'),context=new Proxy(native,{get(t,key){
   if(key==='drawImage')return(image,...args)=>{assert(!image.disposed,'drawing disposed image');draws++;if(id==='face-preview')previewTransforms.push(t.getTransform());return t.drawImage(image,...args);};
   const value=t[key];
   if(id==='crystal-view'&&options.traceStructure&&key==='createRadialGradient')return(...args)=>{
    const gradient=value.apply(t,args),record={method:key,args:Array.from(args),stops:[]};
    const addColorStop=gradient.addColorStop.bind(gradient);
    gradient.addColorStop=(offset,color)=>{record.stops.push([offset,color]);return addColorStop(offset,color);};
    structureCalls.push(record);return gradient;
   };
   if(id==='crystal-view'&&options.traceStructure&&['arc','stroke','strokeText','fillText','setLineDash'].includes(key))return(...args)=>{
    structureCalls.push({method:key,args:args.map(arg=>Array.isArray(arg)?Array.from(arg):arg),lineWidth:t.lineWidth,lineDash:Array.from(t.getLineDash())});
    return value.apply(t,args);
   };
   return typeof value==='function'?value.bind(t):value;
  },set(t,key,v){t[key]=v;return true;}});
  el(id).getContext=()=>context;
  Object.defineProperties(el(id),{width:{get:()=>surface.width,set:v=>surface.width=v},height:{get:()=>surface.height,set:v=>surface.height=v}});
 }
 el('crystal-view').getBoundingClientRect=()=>({left:0,top:0,...(options.pip&&el('structure-card').parentElement===el('crystal-pip-slot')?{width:142,height:128}:options.pip&&el('structure-card').parentElement===el('crystal-dialog-slot')?{width:320,height:280}:{width:280,height:240})});
 const pipMedia={matches:Boolean(options.pip),addEventListener(k,fn){this.handler=fn;}};
 if(options.pip){
  el('structure-card').append(el('crystal-view'));el('structure-card-home').append(el('structure-card'));
  el('crystal-dialog').showModal=function(){this.open=true;};
  el('crystal-dialog').close=function(){this.open=false;this.handlers.close();};
 }
 const buttons={models:(options.hcp?['FCC','BCC','HCP']:['FCC','BCC']).map(model=>Object.assign(new Element(),{dataset:{model}})),editions:['teaching','day'].map(edition=>Object.assign(new Element(),{dataset:{edition}})),views:['001','110','111'].map(view=>Object.assign(new Element(),{dataset:{view}}))};
 function track(image,file){image.file=file;image.disposed=false;active.add(image);image.close=()=>{if(!image.disposed){image.disposed=true;active.delete(image);closed++;}};return image;}
 class HtmlImage extends Image{
  set src(url){const blob=blobs.get(url),file=blob?blob.file:url;this._url=url;track(this,file);super.src=fs.readFileSync(path.join(root,file));}
  get src(){return this._url;}removeAttribute(){if(this.close)this.close();}
 }
 const document={hidden:false,body:new Element('body'),getElementById:el,querySelectorAll:s=>s==='[data-model]'?buttons.models:s==='[data-edition]'?buttons.editions:buttons.views,createElement:tag=>new Element(tag),createElementNS:(ns,tag)=>new Element(tag),createTextNode:text=>({text}),addEventListener:(k,fn)=>docEvents[k]=fn};
 const location=new URL((options.origin||'https://example.test/')+(options.full?'index-drawings.html':'index-lite.html')+(options.query||''));
 class TestURL extends URL {
  static createObjectURL(blob){const url='blob:'+ ++id;blobs.set(url,blob);return url;}
  static revokeObjectURL(url){blobs.delete(url);}
 }
 const sandbox={console,document,DOMException,AbortController,Image:HtmlImage,setTimeout,clearTimeout,URL:TestURL,URLSearchParams,location,navigator:{clipboard:{async writeText(value){if(options.clipboardFailure)throw new Error('Clipboard unavailable');clipboard=value;}}},
  requestAnimationFrame(fn){frames.set(++id,fn);return id;},cancelAnimationFrame(id){frames.delete(id);},ResizeObserver:class{observe(){}},
  window:{devicePixelRatio:3,location,scrollX:0,scrollY:0,scrollTo(x,y){this.scrollX=x;this.scrollY=y;},addEventListener:(k,fn)=>winEvents[k]=fn,matchMedia:query=>query.includes('max-width')?pipMedia:({media:query,matches:Boolean(options.reducedMotion&&query.includes('reduced-motion')||options.coarsePointer&&query.includes('coarse')),addEventListener(){},removeEventListener(){}})},
  fetch:async(file,{signal})=>{
   requests.push(file);
   if(options.delay)await new Promise((resolve,reject)=>{const done=()=>{signal.removeEventListener('abort',abort);resolve();};const timer=setTimeout(done,options.delay);function abort(){clearTimeout(timer);aborted++;reject(new DOMException('cancelled','AbortError'));}signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();});
   if(signal.aborted)throw new DOMException('cancelled','AbortError');
   const bad=[...faults].some(part=>file.includes(part)) || options.rejectWebP && file.endsWith('.webp');
   return{ok:!bad,status:bad?503:200,blob:async()=>({file})};
  },
  createImageBitmap:options.htmlFallback?undefined:async(blob)=>new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(track(image,blob.file));image.onerror=reject;image.src=fs.readFileSync(path.join(root,blob.file));})
 };
 if(options.vector)Object.assign(sandbox.window,{Path2D,DOMMatrix});
 vm.createContext(sandbox);
 // Exercise the same scripts in the same order as the published HTML.
 const html=fs.readFileSync(path.join(root,options.full?'index-drawings.html':'index-lite.html'),'utf8');
 for(const [,file] of html.matchAll(/<script src="([^"?]+)(?:\?[^"]*)?" defer>/g)){
  if(file===options.missingScript)continue;
  if(file==='usage-stats.js')continue; // isolated in verify-stats.cjs
  let source=fs.readFileSync(path.join(root,file),'utf8');
  if(file==='viewer-shared.js')source=source.replace(/\}\)\(\);\s*$/,'window.probe={get linked(){return linked},get band(){return band},get q(){return q},get model(){return model},get activePair(){return activePair},get comparisonActive(){return comparisonActive},get zoom(){return zoom},get key(){return textureKey()},get ready(){return ready},get selected(){return selected},get faces(){return data.faces},get pointers(){return pointers},get visible(){return visible},get crystalView(){return crystalView},rotate,frontFace,drawPreview:typeof drawPreview==="function"?drawPreview:null};})();');
  vm.runInContext(source,sandbox);
  // Browser globalThis is window; this VM intentionally keeps the DOM facade separate.
  if(file==='science/core.js')sandbox.window.KikuchiCore=sandbox.KikuchiCore;
  if(file==='science/crystal-structure.js')sandbox.window.KikuchiStructure=sandbox.KikuchiStructure;
  if(file==='science/atlas.js')sandbox.window.KikuchiAtlas=sandbox.KikuchiAtlas;
  if(file==='science/spatial.js')sandbox.window.KikuchiSpatial=sandbox.KikuchiSpatial;
 }
 const h={surfaces,previewTransforms,structureCalls,el,buttons,sandbox,document,docEvents,winEvents,requests,active,frames,faults,pipMedia,probe:sandbox.window.probe,
  get aborted(){return aborted;},get closed(){return closed;},get draws(){return draws;},get clipboard(){return clipboard;},
  flush(){for(let n=0;n<3&&frames.size;n++){const pending=[...frames.values()];frames.clear();pending.forEach(fn=>fn(100+n*16));}},
  async ready(){await until(()=>el('loading').hidden&&(options.full||el('detail-status').textContent==='高清细节已载入'));h.flush();},
  close(){if(winEvents.pagehide)winEvents.pagehide();else for(const image of [...active])image.close();},
  save(name){h.flush();fs.writeFileSync(path.join(output,name+'.png'),surfaces.viewer.toBuffer('image/png'));},
  get pixelBytes(){return [...active].reduce((n,image)=>n+image.width*image.height*4,0);}
 };return h;
}

test('legacy engines without vector paths still load one atlas and one lossless detail, with a bounded canvas',async()=>{
 const h=harness();try{await h.ready();assert.equal(h.requests.length,2);assert.equal(h.active.size,2);assert(h.requests.every(p=>p.includes('/lite/original-fcc/')));
 assert(h.pixelBytes<10000000);assert.equal(h.el('viewer').width,585);assert.equal(h.el('viewer').height,720);h.save('phone-teaching-fcc');
 const transferred=h.requests.reduce((n,file)=>n+fs.statSync(path.join(root,file)).size,0);
 fs.writeFileSync(path.join(output,'initial-metrics.json'),JSON.stringify({imageRequests:h.requests,imageTransferBytes:transferred,decodedTexturePixelBytes:h.pixelBytes,mainCanvasPixelBytes:585*720*4,previewCanvasPixelBytes:512*512*4,scope:'Native Canvas with simulated network and ImageBitmap lifetime; not measured browser process memory.'},null,2));
 }finally{h.close();}
});

test('four model combinations retain camera and zoom, point presets correctly, and release old images',async()=>{
 const h=harness({width:1100,height:850});try{await h.ready();h.el('zoom-in').handlers.click();
 for(const edition of h.buttons.editions){
  const before=JSON.stringify(h.probe.q),zoom=h.probe.zoom;edition.handlers.click();await h.ready();assert.equal(JSON.stringify(h.probe.q),before);assert.equal(h.probe.zoom,zoom);
  for(const model of h.buttons.models){
   model.handlers.click();await h.ready();assert.equal(h.active.size,2);assert.equal(h.probe.key,model.dataset.model+(edition.dataset.edition==='teaching'?'_original':''));
   for(const b of h.buttons.views){b.handlers.click();await h.ready();const f=h.probe.faces[h.probe.frontFace()];assert.equal(f.hkl.join(''),b.dataset.view);}
   h.el('reset').handlers.click();await h.ready();h.save('desktop-'+edition.dataset.edition+'-'+model.dataset.model);
  }
 }
 assert(h.closed>10);assert(h.el('viewer').width*h.el('viewer').height<=1503000);
 }finally{h.close();assert.equal(h.active.size,0);}
});

test('rapid FCC/BCC switching cancels outdated downloads without stale textures',async()=>{
 const h=harness({delay:40});try{
 h.buttons.models[1].handlers.click();h.buttons.models[0].handlers.click();h.buttons.editions[1].handlers.click();h.buttons.editions[0].handlers.click();
 await h.ready();assert(h.aborted>=3);assert.equal(h.active.size,2);assert([...h.active].every(i=>i.file.includes('/lite/original-fcc/')));
 }finally{h.close();}
});

test('detail failure keeps the sphere usable and retry restores detail',async()=>{
 const h=harness({delay:30});try{
 h.faults.add('/face-');h.faults.add('assets/fcc-');await until(()=>!h.el('retry-detail').hidden&&h.probe.ready);
 h.flush();assert(h.draws>0);assert.equal(h.active.size,1);assert.equal(h.el('loading').hidden,true);
 h.faults.clear();h.el('retry-detail').handlers.click();await h.ready();assert.equal(h.active.size,2);
 }finally{h.close();}
});

test('atlas failure offers retry rather than claiming local assets are incomplete',async()=>{
 const h=harness({delay:30});try{
 h.faults.add('/atlas.');await until(()=>!h.el('retry-model').hidden);assert.equal(h.probe.ready,false);assert.match(h.el('loading-message').textContent,/网络/);
 h.faults.clear();h.el('retry-model').handlers.click();await h.ready();assert.equal(h.active.size,2);
 }finally{h.close();}
});

test('JPEG/PNG fallback and image elements work when WebP or ImageBitmap is unavailable',async()=>{
 const h=harness({htmlFallback:true,rejectWebP:true});try{await h.ready();assert.equal(h.active.size,2);assert(h.requests.some(p=>p.endsWith('atlas.jpg')));assert(h.requests.some(p=>p.startsWith('assets/fcc-')&&p.endsWith('.png')));h.save('phone-compatible-fallback');}
 finally{h.close();assert.equal(h.active.size,0);}
});

test('background suspends drawing and releases detail; page cache restoration reloads without changing angle',async()=>{
 const h=harness();try{await h.ready();h.el('spin').handlers.click();h.flush();assert(h.frames.size>0);
 h.document.hidden=true;h.docEvents.visibilitychange();assert.equal(h.frames.size,0);assert.equal(h.active.size,1);
 h.document.hidden=false;h.docEvents.visibilitychange();h.el('spin').handlers.click();await sleep(200);await h.ready();
 const q=JSON.stringify(h.probe.q),zoom=h.probe.zoom;h.winEvents.pagehide();assert.equal(h.active.size,0);h.winEvents.pageshow({persisted:true});await h.ready();assert.equal(JSON.stringify(h.probe.q),q);assert.equal(h.probe.zoom,zoom);
 }finally{h.close();}
});

test('drag and pinch still rotate and zoom while keeping only the settled front face in high resolution',async()=>{
 const h=harness();try{await h.ready();const canvas=h.el('viewer'),q=JSON.stringify(h.probe.q);
 const event=(id,x,y,type='pointerdown')=>({pointerId:id,clientX:x,clientY:y,button:0,type,preventDefault(){}});
 canvas.handlers.pointerdown(event(1,100,100));canvas.handlers.pointermove(event(1,130,110));canvas.handlers.pointerup(event(1,130,110,'pointerup'));await sleep(200);await h.ready();assert.notEqual(JSON.stringify(h.probe.q),q);assert.equal(h.probe.selected,h.probe.frontFace());
 canvas.handlers.pointerdown(event(1,100,100));canvas.handlers.pointerdown(event(2,200,100));canvas.handlers.pointermove(event(2,250,100));canvas.handlers.pointerup(event(2,250,100,'pointerup'));canvas.handlers.pointerup(event(1,100,100,'pointerup'));assert.equal(h.probe.zoom,1.5);assert.equal(h.probe.pointers.size,0);await sleep(200);await h.ready();assert.equal(h.active.size,2);
 }finally{h.close();}
});

test('all 26 crystal directions are selectable, including the antipodal [00-1] face',async()=>{
 const h=harness();try{await h.ready();assert.equal(h.el('face-picker').children.length,26);
 for(let i=0;i<h.probe.faces.length;i++){
  h.el('face-picker').handlers.change({target:{value:String(i)}});await h.ready();
  assert.equal(h.probe.frontFace(),i);assert.equal(h.probe.selected,i);
  assert(h.probe.q.every(Number.isFinite));assert.equal(h.el('face-label').textContent,h.probe.faces[i].label);
 }
 }finally{h.close();}
});

test('sharing and rendering-mode changes preserve edition, crystal, angle, zoom and selected face',async()=>{
 const h=harness({query:'?edition=day&crystal=BCC&q=0.1,0.2,0.3,0.9&zoom=135&face=19'});let restored;
 try{await h.ready();assert.equal(h.probe.key,'BCC');assert.equal(h.probe.selected,19);assert.equal(h.probe.zoom,1.35);
 await h.el('share').handlers.click();const shared=new URL(h.clipboard);
 assert.equal(shared.searchParams.get('edition'),'day');assert.equal(shared.searchParams.get('crystal'),'BCC');assert.equal(shared.searchParams.get('face'),'19');
 restored=harness({query:shared.search});await restored.ready();
 assert.equal(restored.probe.selected,h.probe.selected);assert.equal(restored.probe.zoom,h.probe.zoom);
 h.probe.q.forEach((v,i)=>assert(Math.abs(v-restored.probe.q[i])<0.000002));
 h.el('render-mode-link').handlers.click();const mode=new URL(h.el('render-mode-link').href);
 assert.equal(mode.pathname,'/index-drawings.html');assert.equal(mode.search,shared.search);
 }finally{h.close();if(restored)restored.close();}
});

test('sharing offers a selectable URL when clipboard permission is unavailable',async()=>{
 const h=harness({clipboardFailure:true});try{await h.ready();await h.el('share').handlers.click();
 assert.equal(h.el('share-fallback').hidden,false);assert.match(h.el('share-fallback').value,/edition=teaching&crystal=FCC/);assert.match(h.el('share-status').textContent,/请复制/);
 }finally{h.close();}
});


test('all 104 local previews keep the center text upright and the entire image inside the canvas',async()=>{
 const sheet=createCanvas(8*210,13*230),sc=sheet.getContext('2d');sc.fillStyle='#fff';sc.fillRect(0,0,sheet.width,sheet.height);
 let cell=0;
 for(const edition of ['teaching','day'])for(const crystal of ['FCC','BCC']){
  const h=harness({query:`?edition=${edition}&crystal=${crystal}`});
  try{await h.ready();
   for(let i=0;i<26;i++){
    h.el('face-picker').handlers.change({target:{value:String(i)}});await h.ready();
    const m=h.previewTransforms.at(-1),face=h.probe.faces[i];
    const [dx,dy]=edition==='day'?face.textDirections[crystal]:[1,0];
    assert(Math.abs(m.b*dx+m.d*dy)<1e-5,`${edition} ${crystal} ${i}: text is tilted`);
    assert(m.a*dx+m.c*dy>0,`${edition} ${crystal} ${i}: text is upside down`);
    const [w,height]=h.sandbox.window.KIKUCHI_LITE.sets[h.probe.key].faces[i].size;
    for(const [x,y]of [[0,0],[w,0],[0,height],[w,height]]){
     const px=m.a*x+m.c*y+m.e,py=m.b*x+m.d*y+m.f;
     assert(px>=-.001&&px<=512.001&&py>=-.001&&py<=512.001,'preview clipped');
    }
    const x=cell%8*210,y=Math.floor(cell/8)*230;
    sc.drawImage(h.surfaces['face-preview'],x,y,200,200);sc.fillStyle='#111';sc.font='14px sans-serif';sc.fillText(`${edition} ${crystal} #${i}`,x+5,y+218);cell++;
    assert.equal(h.active.size,2);
   }
  }finally{h.close();}
 }
 fs.writeFileSync(path.join(output,'all-preview-directions.png'),sheet.toBuffer('image/png'));
});
// HCP cases exercise the same viewer and resource lifecycle as the legacy suite.

const C=require('../science/core.js'),A=require('../science/atlas.js');
const closeVector=(a,b,tol=1e-8)=>assert(Math.hypot(...a.map((x,i)=>x-b[i]))<tol);
test('HCP uses its own 26 named facets and keeps the original lite memory budget',async()=>{
 const h=harness({query:'?crystal=HCP&edition=day',hcp:true});try{
  await h.ready();assert.equal(h.probe.key,'HCP_original');assert.equal(h.probe.faces.length,26);
  assert.equal(h.probe.faces.filter(f=>f.vertices.length===6).length,20);
  assert.equal(h.el('face-label').textContent,'[0001]');assert.equal(h.el('edition-options').hidden,true);
  assert.equal(h.el('download-block').hidden,true);assert(h.pixelBytes<10000000);
  assert.equal(h.requests.length,2);assert.equal(h.active.size,2);
  for(let i=0;i<26;i++){
   h.el('face-picker').handlers.change({target:{value:String(i)}});await h.ready();
   const f=h.probe.faces[i];assert.equal(h.probe.selected,i);assert.equal(h.el('face-label').textContent,f.label);
   closeVector(h.probe.rotate(f.direction),[0,0,1]);closeVector(h.probe.rotate(f.normal),[0,0,1]);
  }
  h.save('hcp-all-facets-last');
 }finally{h.close();}
});
test('four HCP presets centre the actual requested direction and its local image',async()=>{
 const h=harness({query:'?crystal=HCP',hcp:true});try{
  await h.ready();
  for(let i=0;i<4;i++){
   h.el('hcp-view-'+i).handlers.click();await h.ready();
   const p=h.sandbox.window.KIKUCHI_HCP.presets[i],f=h.probe.faces[h.probe.selected];
   closeVector(h.probe.rotate(p.vector),[0,0,1]);assert.equal(f.label,p.label);
   const t=h.previewTransforms.at(-1),[x,y]=f.pixelCenter;
   assert(Math.abs(t.a*x+t.c*y+t.e-256)<1e-3,'preview centre x '+(t.a*x+t.c*y+t.e));assert(Math.abs(t.b*x+t.d*y+t.f-256)<1e-3,'preview centre y '+(t.b*x+t.d*y+t.f));
   assert.equal(h.el('hcp-view-'+i)['aria-pressed'],'true');
  }
  h.el('reset').handlers.click();await h.ready();assert.equal(h.el('face-label').textContent,'[0001]');
 }finally{h.close();}
});
for(const full of [false,true])test((full?'full':'lite')+' comparison preserves both specified directions and exact round trip',async()=>{
 const h=harness({query:'?crystal=HCP',hcp:true,full});try{
  await h.ready();const M=A.comparisonMapping().M,H=h.sandbox.window.KIKUCHI_HCP;
  for(const i of [0,1]){
   h.el('hcp-view-'+i).handlers.click();await h.ready();h.el('zoom-in').handlers.click();
   const before=h.probe.q.slice(),zoom=h.probe.zoom,pair=H.comparison.pairs[i];
   const directions=[[1,0,0],[0,1,0],[0,0,1]].map(v=>({f:v,screen:h.probe.rotate(C.mv(M,v))}));
   h.el('compare-crystal').handlers.click();await h.ready();assert.equal(h.probe.model,'FCC');assert.equal(h.probe.zoom,zoom);
   assert.equal(h.el('face-label').textContent,pair.FCC.label);
   for(const d of directions)closeVector(h.probe.rotate(d.f),d.screen);
   h.el('compare-crystal').handlers.click();await h.ready();
   closeVector(h.probe.q,before);assert.equal(h.el('face-label').textContent,pair.HCP.label);
  }
 }finally{h.close();}
});
test('ordinary switching restores HCP independently and restores Day after explicit comparison',async()=>{
 const h=harness({hcp:true});try{
  await h.ready();h.buttons.editions[1].handlers.click();await h.ready();h.buttons.views[2].handlers.click();await h.ready();
  const q=h.probe.q.slice();h.el('zoom-in').handlers.click();const zoom=h.probe.zoom;
  h.el('compare-crystal').handlers.click();await h.ready();assert.equal(h.probe.key,'HCP_original');
  h.buttons.models[0].handlers.click();await h.ready();assert.equal(h.probe.key,'FCC');closeVector(h.probe.q,q);assert.equal(h.probe.zoom,zoom);
  h.buttons.models[2].handlers.click();await h.ready();h.el('hcp-view-3').handlers.click();await h.ready();const hq=h.probe.q.slice();
  h.buttons.models[1].handlers.click();await h.ready();assert.equal(h.probe.key,'BCC');
  h.buttons.models[2].handlers.click();await h.ready();closeVector(h.probe.q,hq);assert.equal(h.el('face-label').textContent,'[101̅1]');
 }finally{h.close();}
});
test('HCP rapid switches cancel stale textures, and WebP fallback loads HCP PNG/JPEG',async()=>{
 const h=harness({hcp:true,delay:35,htmlFallback:true,rejectWebP:true});try{
  h.buttons.models[2].handlers.click();h.buttons.models[0].handlers.click();h.buttons.models[2].handlers.click();await h.ready();
  assert.equal(h.probe.model,'HCP');assert.equal(h.active.size,2);assert([...h.active].every(i=>i.file.includes('/hcp/')));
  assert(h.requests.some(p=>p==='assets/lite/hcp/atlas.jpg'));assert(h.requests.some(p=>p.startsWith('assets/hcp/face-')));
 }finally{h.close();}
});
test('comparison links restore exact HCP member and comparison state across both renderers',async()=>{
 const h=harness({query:'?crystal=HCP',hcp:true});let restored;
 try{
  await h.ready();h.el('hcp-view-1').handlers.click();await h.ready();h.el('compare-crystal').handlers.click();await h.ready();
  h.el('compare-crystal').handlers.click();await h.ready();await h.el('share').handlers.click();
  const url=new URL(h.clipboard),q=h.probe.q.slice();assert.equal(url.searchParams.get('compare'),'dense');
  restored=harness({query:url.search,hcp:true,full:true});await restored.ready();
  closeVector(restored.probe.q,q,2e-6);assert.equal(restored.probe.activePair.id,'dense');
  assert.equal(restored.el('face-label').textContent,'[112̅0]');
  restored.el('viewer').handlers.keydown({key:'ArrowLeft',preventDefault(){}});assert.equal(restored.el('compare-crystal').hidden,true);assert.equal(restored.probe.comparisonActive,false);
  const free=restored.probe.q.slice();restored.buttons.models[0].handlers.click();await restored.ready();restored.buttons.models[2].handlers.click();await restored.ready();closeVector(restored.probe.q,free);
 }finally{h.close();if(restored)restored.close();}
});

// Exercise the real passive structure renderer through the unchanged viewer actions.
// Geometry expectations are compared with the original viewer's rotate(), not a
// second call to the structure module's quaternion conversion.
function linkedScene(h){
 h.flush();
 const view=h.probe.crystalView,scene=view&&view.current;
 assert(scene,'linked structure has a calculated scene');
 assert.equal(scene.crystal,h.probe.model);
 closeVector(h.probe.rotate(scene.viewAxis),[0,0,1]);
 for(const atom of scene.atoms)closeVector(atom.view,h.probe.rotate(C.sub(atom.position,scene.geometry.center)));
 assert.equal(scene.selectedIndices===null,h.probe.selected===null);
 if(h.probe.selected!==null){
  const face=h.probe.faces[h.probe.selected];
  assert.equal(JSON.stringify(scene.selectedIndices),JSON.stringify(face.hkl));
  const expected=C.angle(C.direction(h.probe.model,face.hkl,scene.ca),scene.viewAxis);
  assert(Math.abs(scene.selectedAngle-expected)<1e-10);
 }
 assert(view.renderCount>0,'actual Canvas renderer ran');
 return scene;
}
const pointerEvent=(pointerId,clientX,clientY,type='pointerdown')=>({pointerId,clientX,clientY,button:0,type,preventDefault(){}});
for(const full of [false,true]){
 const renderer=full?'full':'lite';
 test(renderer+' linked structure follows every FCC/BCC/HCP preset with the complete main orientation',async()=>{
  const h=harness({hcp:true,full});
  try{
   await h.ready();linkedScene(h);
   for(const model of h.buttons.models){
    model.handlers.click();await h.ready();
    const presets=model.dataset.model==='HCP'?[0,1,2,3].map(i=>({button:h.el('hcp-view-'+i),indices:h.sandbox.window.KIKUCHI_HCP.presets[i].indices})):h.buttons.views.map(button=>({button,indices:button.dataset.view.split('').map(Number)}));
    for(const preset of presets){
     preset.button.handlers.click();await h.ready();
     const scene=linkedScene(h),requested=preset.indices||h.probe.faces[h.probe.selected].hkl;
     closeVector(scene.viewAxis,C.unit(C.direction(model.dataset.model,requested,scene.ca)));
     assert.equal(JSON.stringify(scene.directionIndices),JSON.stringify(requested));
     assert(scene.selectedAngle<1e-7);
     const before=h.probe.q.slice(),count=h.probe.crystalView.renderCount;
     h.el('zoom-in').handlers.click();h.flush();closeVector(h.probe.q,before);
     assert.equal(h.probe.crystalView.renderCount,count,'zoom-only changes do not rebuild the passive structure');
    }
   }
  }finally{h.close();}
 });
 test(renderer+' a side-face click changes the reference face without falsifying the structure observation axis',async()=>{
  const h=harness({hcp:true,full});
  try{
   await h.ready();
   const before=h.probe.q.slice(),axis=linkedScene(h).viewAxis.slice();
   const side=h.probe.visible.find(item=>item.i!==h.probe.selected&&item.normal[2]>0.05&&item.normal[2]<0.9);
   assert(side&&side.screen,'initial view exposes a selectable oblique face');
   const [x,y]=side.screen.reduce((sum,p)=>[sum[0]+p[0]/side.screen.length,sum[1]+p[1]/side.screen.length],[0,0]);
   h.el('viewer').handlers.pointerdown(pointerEvent(1,x,y));
   h.el('viewer').handlers.pointerup(pointerEvent(1,x,y,'pointerup'));
   await h.ready();assert.equal(h.probe.selected,side.i);closeVector(h.probe.q,before);
   const scene=linkedScene(h);closeVector(scene.viewAxis,axis);
   assert(scene.selectedAngle>0.1,'selected-face angle remains distinct from the actual line of sight');
   assert.equal(scene.directionIndices,null,'an oblique face must not be labeled as the exact observation axis');
  }finally{h.close();}
 });
 test(renderer+' linked structure follows free drag, keyboard, spin and a shared view in the other renderer',async()=>{
  const h=harness({hcp:true,full,query:'?crystal=HCP'});let restored;
  try{
   await h.ready();h.el('hcp-view-3').handlers.click();await h.ready();
   const before=h.probe.q.slice(),canvas=h.el('viewer');
   canvas.handlers.pointerdown(pointerEvent(2,100,100));canvas.handlers.pointermove(pointerEvent(2,142,116));
   h.flush();assert.notEqual(JSON.stringify(h.probe.q),JSON.stringify(before));linkedScene(h);
   canvas.handlers.pointerup(pointerEvent(2,142,116,'pointerup'));await sleep(200);await h.ready();
   canvas.handlers.keydown({key:'ArrowLeft',preventDefault(){}});linkedScene(h);
   const beforeSpin=h.probe.q.slice();h.el('spin').handlers.click();h.flush();
   assert.notEqual(JSON.stringify(h.probe.q),JSON.stringify(beforeSpin));linkedScene(h);
   h.el('spin').handlers.click();await sleep(200);await h.ready();
   await h.el('share').handlers.click();h.flush();const original=linkedScene(h),url=new URL(h.clipboard);
   restored=harness({hcp:true,full:!full,query:url.search});await restored.ready();
   const scene=linkedScene(restored);closeVector(scene.viewAxis,original.viewAxis,2e-6);
   assert.equal(scene.crystal,'HCP');assert.equal(restored.probe.selected,h.probe.selected);
   for(const axis of [[1,0,0],[0,1,0],[0,0,1]])closeVector(C.mv(scene.R,axis),C.mv(original.R,axis),2e-6);
   assert.equal(scene.directionIndices,null);assert.equal(scene.plane,null);
   h.el('render-mode-link').handlers.click();
   assert.equal(new URL(h.el('render-mode-link').href).search,url.search);
  }finally{h.close();if(restored)restored.close();}
 });
 test(renderer+' linked FCC/HCP comparisons preserve the shared in-plane axes and recover exact HCP orientation',async()=>{
  const h=harness({hcp:true,full,query:'?crystal=HCP'});
  try{
   await h.ready();const M=A.comparisonMapping().M;
   for(const preset of [0,1]){
    h.el('hcp-view-'+preset).handlers.click();await h.ready();
    const before=linkedScene(h),pair=h.probe.activePair.id;
    h.el('compare-crystal').handlers.click();await h.ready();const fcc=linkedScene(h);
    assert.equal(fcc.crystal,'FCC');assert.equal(fcc.comparison.pairId,pair);assert.equal(fcc.comparison.active,true);
    for(const basis of [[1,0,0],[0,1,0],[0,0,1]])closeVector(C.mv(fcc.R,basis),C.mv(before.R,C.mv(M,basis)));
    h.el('compare-crystal').handlers.click();await h.ready();const after=linkedScene(h);
    assert.equal(after.crystal,'HCP');assert.equal(after.comparison.pairId,pair);assert.equal(after.comparison.active,true);
    for(const basis of [[1,0,0],[0,1,0],[0,0,1]])closeVector(C.mv(after.R,basis),C.mv(before.R,basis));
   }
  }finally{h.close();}
 });
}
test('linked structure calculation remains available while main atlas loading fails',async()=>{
 const h=harness({hcp:true,delay:30,query:'?crystal=HCP'});
 try{
  h.faults.add('/atlas.');h.flush();linkedScene(h);
  await until(()=>!h.el('retry-model').hidden);assert.equal(h.probe.ready,false);
  h.el('hcp-view-3').handlers.click();h.flush();const scene=linkedScene(h);
  assert.equal(JSON.stringify(scene.directionIndices),JSON.stringify([1,0,-1,1]));
  assert(scene.atoms.length>0);assert(scene.selectedAngle<1e-7);
 }finally{h.close();}
});

// The controls below run the production structure renderer on a native Canvas.
// This facade supplies DOM events only; no drawing or reference logic is mocked.
function structureEvent(h,id,type,properties={}){
 const element=typeof id==='string'?h.el(id):id;
 assert.equal(typeof element.handlers[type],'function',`${typeof id==='string'?id:element.tagName} handles ${type}`);
 return element.handlers[type]({target:element,currentTarget:element,type,button:0,preventDefault(){},...properties});
}
function chooseColumn(h){
 const scene=linkedScene(h),index=scene.columns.reduce((best,column,i)=>column.atoms.length>scene.columns[best].atoms.length?i:best,0);
 assert(scene.columns[index].atoms.length>1,'axial view has a real coincident atom column');
 const expected=scene.columns[index].atoms.slice().sort((a,b)=>b.view[2]-a.view[2]||a.id.localeCompare(b.id)).map(atom=>atom.id);
 const q=h.probe.q.slice();structureEvent(h,'structure-column','change',{target:{value:String(index)}});h.flush();
 assert.equal(JSON.stringify(h.probe.crystalView.columnSelection.ids),JSON.stringify(expected));
 closeVector(h.probe.q,q);assert.equal(h.probe.crystalView.activeAtomId,expected[0]);
 return expected;
}
function depthRows(h){return h.el('structure-depth-rows').children.filter(row=>row.tagName==='BUTTON');}
function checkDepthReadout(h){
 const scene=linkedScene(h),byId=new Map(scene.atoms.map(atom=>[atom.id,atom]));
 for(const row of depthRows(h)){
  const atom=byId.get(row.dataset.atomId);assert(atom);
  assert(row.getAttribute('aria-label').endsWith('z/a = '+atom.view[2].toFixed(3)),'accessible depth is the actual current view z coordinate');
  const marker=row.children[1].children[0],fraction=parseFloat(marker.style.left)/100;
  const displayedZ=scene.geometry.extent*(1-2*fraction);
  assert(Math.abs(displayedZ-atom.view[2])<1e-9,'depth lanes use a shared physical scale, not row order or cosmetic spacing');
 }
}
async function structurePreset(h,model){
 h.buttons.models.find(button=>button.dataset.model===model).handlers.click();await h.ready();
 (model==='HCP'?h.el('hcp-view-0'):h.buttons.views[0]).handlers.click();await h.ready();
 return linkedScene(h);
}
function structurePointer(h,column,{move=0,cancel=false,pointerType='mouse'}={}){
 const scene=linkedScene(h),rect=h.el('crystal-view').getBoundingClientRect(),scale=Math.min(rect.width,rect.height)*.39/scene.geometry.extent;
 const x=rect.left+rect.width/2+column.view[0]*scale,y=rect.top+rect.height/2-column.view[1]*scale;
 structureEvent(h,'crystal-view','pointerdown',{...pointerEvent(7,x,y),pointerType});
 if(move&&h.el('crystal-view').handlers.pointermove)structureEvent(h,'crystal-view','pointermove',{...pointerEvent(7,x+move,y,'pointermove'),pointerType});
 structureEvent(h,'crystal-view',cancel?'pointercancel':'pointerup',{...pointerEvent(7,x+move,y,cancel?'pointercancel':'pointerup'),pointerType});
 structureEvent(h,'crystal-view','click',{clientX:x+move,clientY:y,pointerType});h.flush();
}
for(const full of [false,true]){
 const renderer=full?'full':'lite';
 test(renderer+' locks exact FCC/BCC/HCP references while rotation, face selection and presets retain the same crystal plane',async()=>{
  const h=harness({hcp:true,full});
  try{
   await h.ready();
   for(const model of ['FCC','BCC','HCP']){
    const scene=await structurePreset(h,model),view=h.probe.crystalView,q=h.probe.q.slice();
    assert.equal(view.reference,null);assert(scene.plane);assert.equal(h.el('structure-lock').disabled,false);
    structureEvent(h,'structure-lock','click');h.flush();closeVector(h.probe.q,q);
    const reference=JSON.stringify(view.reference),plane=JSON.stringify(view.reference.plane);
    assert.equal(JSON.stringify(view.reference.indices),JSON.stringify(scene.directionIndices));assert.equal(h.el('structure-lock').getAttribute('aria-pressed'),'true');
    structureEvent(h,'viewer','keydown',{key:'ArrowLeft'});const rotated=linkedScene(h);
    assert.notEqual(JSON.stringify(h.probe.q),JSON.stringify(q),'main camera still rotates with the lock active');
    assert.equal(JSON.stringify(view.reference),reference);assert.equal(JSON.stringify(view.reference.plane),plane);
    assert(h.sandbox.window.KikuchiStructure.referenceView(rotated,view.reference).angle>.09);
    const beforeFace=h.probe.q.slice(),side=h.probe.visible.find(item=>item.i!==h.probe.selected&&item.normal[2]>.05&&item.normal[2]<.9&&item.screen);
    assert(side,'rotated sphere has a visible side face');
    const [x,y]=side.screen.reduce((sum,p)=>[sum[0]+p[0]/side.screen.length,sum[1]+p[1]/side.screen.length],[0,0]);
    structureEvent(h,'viewer','pointerdown',pointerEvent(8,x,y));structureEvent(h,'viewer','pointerup',pointerEvent(8,x,y,'pointerup'));h.flush();
    closeVector(h.probe.q,beforeFace);assert.equal(h.probe.selected,side.i);assert.equal(JSON.stringify(view.reference),reference);
    (model==='HCP'?h.el('hcp-view-1'):h.buttons.views[2]).handlers.click();await h.ready();assert.equal(JSON.stringify(view.reference),reference);
    structureEvent(h,'viewer','keydown',{key:'ArrowRight'});h.flush();
    const lockedPixels=h.surfaces['crystal-view'].toBuffer('image/png'),beforeUnlock=h.probe.q.slice();
    structureEvent(h,'structure-lock','click');h.flush();closeVector(h.probe.q,beforeUnlock);
    assert.equal(view.reference,null);assert.equal(h.el('structure-lock').getAttribute('aria-pressed'),'false');
    assert(!lockedPixels.equals(h.surfaces['crystal-view'].toBuffer('image/png')),'unlock removes the reference overlay from the actual Canvas');
   }
  }finally{h.close();}
 });
 test(renderer+' column controls reveal real depths, keep fixed atom labels after rotation and cycle or clear individual atoms without changing q',async()=>{
  const h=harness({hcp:true,full});
  try{
   await h.ready();
   for(const model of ['FCC','BCC','HCP']){
    await structurePreset(h,model);const view=h.probe.crystalView,ids=chooseColumn(h),q=h.probe.q.slice();
    assert(ids.every(id=>/^-?\d+:-?\d+:-?\d+:\d+$/.test(id)),'stable atom IDs are unambiguous in comma-separated URLs');
    assert.equal(h.el('structure-depth').hidden,false);assert.equal(depthRows(h).length,ids.length);
    assert.equal(JSON.stringify(depthRows(h).map(row=>row.dataset.atomId)),JSON.stringify(ids));
    checkDepthReadout(h);
    const selected=JSON.stringify(view.columnSelection);
    for(let step=1;step<=ids.length;step++){
     structureEvent(h,'structure-column-next','click');h.flush();assert.equal(view.activeAtomId,ids[step%ids.length]);
     assert.equal(depthRows(h).filter(row=>row.getAttribute('aria-pressed')==='true').length,1);
    }
    structureEvent(h,depthRows(h).at(-1),'click');h.flush();assert.equal(view.activeAtomId,ids.at(-1));closeVector(h.probe.q,q);
    structureEvent(h,'viewer','keydown',{key:'ArrowLeft'});const rotated=linkedScene(h);
    assert.equal(JSON.stringify(view.columnSelection),selected);assert.equal(view.activeAtomId,ids.at(-1));
    const tracked=h.sandbox.window.KikuchiStructure.columnView(rotated,view.columnSelection);
    assert.equal(tracked.coincident,false,'rotation exposes the original coincident atoms at separate actual screen positions');
    assert.equal(JSON.stringify(depthRows(h).map(row=>row.dataset.atomId)),JSON.stringify(ids));
    checkDepthReadout(h);
    assert(tracked.atoms.some((atom,i)=>i&&Math.abs(atom.view[2]-tracked.atoms[0].view[2])>.01),'listed atoms retain physically distinct depths');
    const beforeClear=h.probe.q.slice();structureEvent(h,'structure-column-clear','click');h.flush();closeVector(h.probe.q,beforeClear);
    assert.equal(view.columnSelection,null);assert.equal(view.activeAtomId,null);assert.equal(h.el('structure-depth').hidden,true);
   }
  }finally{h.close();}
 });
 test(renderer+' atom-column Canvas clicks work while drags, touch scrolling and cancelled gestures do not select',async()=>{
  const h=harness({hcp:true,full,coarsePointer:true});
  try{
   await h.ready();const scene=await structurePreset(h,'FCC'),view=h.probe.crystalView,q=h.probe.q.slice();
   const column=scene.columns.find(column=>column.atoms.length>2);assert(column);
   structurePointer(h,column,{move:24,pointerType:'touch'});assert.equal(view.columnSelection,null);closeVector(h.probe.q,q);
   structurePointer(h,column,{cancel:true,pointerType:'touch'});assert.equal(view.columnSelection,null);
   structurePointer(h,column);assert(view.columnSelection);assert.equal(view.columnSelection.ids.length,column.atoms.length);closeVector(h.probe.q,q);
   structureEvent(h,'structure-column-clear','click');structurePointer(h,column,{pointerType:'touch'});assert(view.columnSelection);closeVector(h.probe.q,q);
  }finally{h.close();}
 });
 test(renderer+' sharing restores locked reference, rotated tracked atoms and individual focus in the other renderer',async()=>{
  const h=harness({hcp:true,full});let restored;
  try{
   await h.ready();
   for(const model of ['FCC','BCC','HCP']){
    await structurePreset(h,model);structureEvent(h,'structure-lock','click');const ids=chooseColumn(h);
    structureEvent(h,depthRows(h).at(-1),'click');structureEvent(h,'viewer','keydown',{key:'ArrowLeft'});
    // Share before the queued frame: the URL writer must synchronize q/state.
    await h.el('share').handlers.click();const url=new URL(h.clipboard),view=h.probe.crystalView,original=linkedScene(h);
    assert.equal(url.searchParams.get('svref'),view.reference.indices.join(','));assert.equal(url.searchParams.get('svatoms'),ids.join(','));assert.equal(url.searchParams.get('svfocus'),ids.at(-1));
    restored=harness({hcp:true,full:!full,query:url.search});await restored.ready();const target=restored.probe.crystalView,scene=linkedScene(restored);
    closeVector(restored.probe.q,h.probe.q,2e-6);closeVector(scene.viewAxis,original.viewAxis,2e-6);
    assert.equal(JSON.stringify(target.reference),JSON.stringify(view.reference));assert.equal(JSON.stringify(target.columnSelection),JSON.stringify(view.columnSelection));assert.equal(target.activeAtomId,ids.at(-1));
    assert.equal(JSON.stringify(depthRows(restored).map(row=>row.dataset.atomId)),JSON.stringify(ids));
    h.el('render-mode-link').handlers.click();assert.equal(new URL(h.el('render-mode-link').href).search,url.search);
    restored.close();restored=null;
    // A structure switch followed immediately by sharing must not serialize stale atoms.
    h.buttons.models.find(button=>button.dataset.model!==model).handlers.click();await h.el('share').handlers.click();
    const switched=new URL(h.clipboard);for(const name of ['svref','svatoms','svfocus'])assert.equal(switched.searchParams.has(name),false);
    assert.equal(view.reference,null);assert.equal(view.columnSelection,null);assert.equal(view.activeAtomId,null);await h.ready();
   }
  }finally{h.close();if(restored)restored.close();}
 });
 test(renderer+' malformed shared reference and atom state is ignored without disrupting the main view',async()=>{
  for(const query of [
   '?svref=nope&svatoms=not-an-atom&svfocus=not-an-atom',
   '?svref=0,0,0&svatoms=999:999:999:0&svfocus=999:999:999:0',
   '?crystal=HCP&svref=1,1,1,0&svatoms=0:0:0:0,0:0:0:0&svfocus=0:0:0:0'
  ]){
   const h=harness({hcp:true,full,query});
   try{
    await h.ready();linkedScene(h);const view=h.probe.crystalView;
    assert.equal(view.reference,null);assert.equal(view.columnSelection,null);assert.equal(view.activeAtomId,null);
    await h.el('share').handlers.click();const url=new URL(h.clipboard);for(const name of ['svref','svatoms','svfocus'])assert.equal(url.searchParams.has(name),false);
   }finally{h.close();}
  }
 });
}
test('HCP tilted direction locks no invented same-index plane, and changing c/a clears reference and atom tracking',async()=>{
 const h=harness({hcp:true,query:'?crystal=HCP'});
 try{
  await h.ready();h.el('hcp-view-3').handlers.click();await h.ready();const view=h.probe.crystalView,scene=linkedScene(h),q=h.probe.q.slice();
  assert.equal(JSON.stringify(scene.directionIndices),JSON.stringify([1,0,-1,1]));assert.equal(scene.plane,null);
  structureEvent(h,'structure-lock','click');h.flush();assert.equal(view.reference.plane,null);closeVector(h.probe.q,q);
  structureEvent(h,'viewer','keydown',{key:'ArrowRight'});h.flush();assert.equal(view.reference.plane,null);
  h.el('hcp-view-0').handlers.click();await h.ready();chooseColumn(h);assert(view.reference);assert(view.columnSelection);
  h.sandbox.window.KIKUCHI_HCP.cOverA=1.7;h.el('zoom-in').handlers.click();h.flush();
  assert.equal(view.current.ca,1.7);assert.equal(view.reference,null);assert.equal(view.columnSelection,null);assert.equal(view.activeAtomId,null);
 }finally{h.close();}
});
for(const full of [false,true])test((full?'full':'lite')+' atom colors distinguish computed coincident columns without count labels or displaced sites',async()=>{
 const h=harness({hcp:true,full,traceStructure:true}),samples=new Map(),categories=new Set();
 const rgb=color=>{
  const match=/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(color);assert(match,'the depth stop is a computed RGB color');
  return match.slice(1).map(Number);
 };
 function checkColors(scene){
  const gradients=h.structureCalls.filter(call=>call.method==='createRadialGradient').slice(-scene.columns.length);
  assert.equal(gradients.length,scene.columns.length,'the production renderer paints one calculated disk per projected column');
  const rect=h.el('crystal-view').getBoundingClientRect(),scale=Math.min(rect.width,rect.height)*.39/scene.geometry.extent;
  const depths={single:[],overlap:[]};
  scene.columns.forEach((column,index)=>{
   const gradient=gradients[index],overlap=column.atoms.length>1,category=overlap?'overlap':'single';categories.add(category);
   closeVector(gradient.args.slice(3,5),[rect.width/2+column.view[0]*scale,rect.height/2-column.view[1]*scale]);
   const color=rgb(gradient.stops.find(stop=>stop[0]===.35)[1]),[r,g,b]=color;
   assert(g>r,'both categories retain a restrained cool palette');
   assert.equal(b-g>g-r,overlap,'only genuinely coincident multi-atom columns use the blue-gray hue');
   const depth=(column.view[2]+scene.geometry.extent)/(2*scene.geometry.extent);
   depths[category].push({depth,lightness:color.reduce((sum,c)=>sum+c,0)});
   const key=category+':'+depth.toFixed(8),sample=samples.get(key);
   if(sample){assert.deepEqual(gradient.stops,sample.stops,'the same normalized depth and column category use the same palette across structures');sample.crystals.add(scene.crystal);}
   else samples.set(key,{stops:gradient.stops,crystals:new Set([scene.crystal])});
  });
  for(const group of Object.values(depths)){
   group.sort((a,b)=>a.depth-b.depth);
   for(let i=1;i<group.length;i++)assert(group[i].lightness<=group[i-1].lightness,'brightness still represents front/back depth within each hue category');
  }
  assert(!h.structureCalls.some(call=>['fillText','strokeText'].includes(call.method)&&/^\d+$/.test(String(call.args[0]))),'no permanent Arabic overlap count is painted on the atom disks');
  assert.match(h.el('structure-legend').textContent,/单个原子.*重叠原子列.*明暗.*深度/);
 }
 try{
  await h.ready();
  for(const model of ['FCC','BCC','HCP']){
   await structurePreset(h,model);
   const positions=new Map(linkedScene(h).atoms.map(atom=>[atom.id,JSON.stringify(atom.position)]));
   const presets=model==='HCP'?[0,1,2,3].map(index=>h.el('hcp-view-'+index)):h.buttons.views;
   for(const preset of presets){preset.handlers.click();await h.ready();checkColors(linkedScene(h));}
   // Return to the axial view, then tilt exactly one degree. Its still
   // visually overlapping disks must use SINGLE color once the real
   // projected sites no longer belong to the same mathematical column.
   presets[0].handlers.click();await h.ready();const axial=linkedScene(h);
   assert(axial.columns.some(column=>column.atoms.length>1));
   const [x,y,z,w]=h.probe.q,angle=Math.PI/180,s=Math.sin(angle/2),c=Math.cos(angle/2);
   h.probe.q.splice(0,4,c*x+s*z,c*y+s*w,c*z-s*x,c*w-s*y);
   h.el('zoom-in').handlers.click();const tilted=linkedScene(h);checkColors(tilted);
   assert(tilted.columns.every(column=>column.atoms.length===1),'one-degree tilt separates every previously coincident atom column');
   assert.equal(tilted.atoms.length,positions.size,'palette updates cannot remove atoms');
   for(const atom of tilted.atoms)assert.equal(JSON.stringify(atom.position),positions.get(atom.id),'palette updates cannot move lattice sites');
  }
  assert.deepEqual([...categories].sort(),['overlap','single']);
  assert([...samples.values()].some(sample=>sample.crystals.size===3),'all three structures share at least one directly compared depth/category palette');
 }finally{h.close();}
});
test('a one-degree BCC rotation keeps crowded atom labels legible and marks visually occluded middle/far atoms without displacing sites',async()=>{
 for(const full of [false,true]){
  const h=harness({hcp:true,full,traceStructure:true});
  try{
   await h.ready();const axial=await structurePreset(h,'BCC'),ids=chooseColumn(h),view=h.probe.crystalView;
   assert.equal(ids.length,3,'BCC [001] supplies a near/middle/far three-atom column');
   const positions=new Map(axial.atoms.map(atom=>[atom.id,JSON.stringify(atom.position)]));
   const angle=Math.PI/180;h.probe.q.splice(0,4,0,Math.sin(angle/2),0,Math.cos(angle/2));
   h.el('zoom-in').handlers.click();const scene=linkedScene(h),q=h.probe.q.slice();
   const tracked=h.sandbox.window.KikuchiStructure.columnView(scene,view.columnSelection);
   assert.equal(tracked.coincident,false,'the mathematical projection has already separated');
   const rect=h.el('crystal-view').getBoundingClientRect(),scale=Math.min(rect.width,rect.height)*.39/scene.geometry.extent;
   const radius=Math.max(4.5,Math.min(7,Math.min(rect.width,rect.height)/36));
   const projected=tracked.atoms.map(atom=>[rect.width/2+atom.view[0]*scale,rect.height/2-atom.view[1]*scale]);
   assert(Math.hypot(...C.sub(projected[0],projected[2]))<radius,'all three physical disks still visually overlap');
   for(const atom of scene.atoms)assert.equal(JSON.stringify(atom.position),positions.get(atom.id),'micro-rotation does not move a lattice site');
   for(let active=0;active<ids.length;active++){
    h.structureCalls.length=0;structureEvent(h,depthRows(h)[active],'click');h.flush();
    assert.equal(view.activeAtomId,ids[active]);closeVector(h.probe.q,q);linkedScene(h);checkDepthReadout(h);
    const expectedLabel=String.fromCodePoint(0x2460+active);
    for(const method of ['strokeText','fillText']){
     const labels=h.structureCalls.filter(call=>call.method===method&&/^[①-⑳]$/.test(String(call.args[0])));
     assert.equal(labels.length,1,`${method}: crowded atoms show only one active label`);assert.equal(labels[0].args[0],expectedLabel);
    }
    const rings=[];let arc=null;
    for(const call of h.structureCalls){
     if(call.method==='arc')arc=call.args;
     if(call.method==='stroke'&&arc){if(arc[2]>radius+1)rings.push({arc,stroke:call});arc=null;}
    }
    assert.equal(rings.length,3,'the actual Canvas retains one selection ring per tracked atom');
    for(const point of projected)assert(rings.some(ring=>Math.hypot(ring.arc[0]-point[0],ring.arc[1]-point[1])<1e-9),'rings stay at the actual projected atom centers');
    const activeRing=rings.at(-1);closeVector(activeRing.arc.slice(0,2),projected[active]);
    assert.equal(activeRing.stroke.lineWidth,2,'the active ring is painted last so inactive rings cannot cover it');
    const dashed=h.structureCalls.some(call=>call.method==='setLineDash'&&call.args[0].length>0);
    assert.equal(dashed,active>0,'middle and far atoms are occluded even after mathematical columns separate');
    assert.equal(activeRing.stroke.lineDash.length>0,active>0,'the active ring is actually stroked with the required dash pattern');
   }
  }finally{h.close();}
 }
});

// Integrate the actual PiP adapter with both production viewers and native
// Canvas rendering. The DOM facade changes only layout and dispatches events.
for(const full of [false,true])test((full?'full':'lite')+' PiP transitions preserve the real camera, locked plane, tracked atoms and shared restoration',async()=>{
 const h=harness({hcp:true,full,pip:true});let restored;
 try{
  await h.ready();
  const card=h.el('structure-card'),canvas=h.el('crystal-view'),view=h.probe.crystalView;
  for(const model of ['FCC','BCC','HCP']){
   await structurePreset(h,model);
   assert.equal(card.parentElement,h.el('crystal-pip-slot'));
   assert.equal(h.el('crystal-pip-model').textContent,model);
   assert.equal(h.el('crystal-pip-direction').textContent,h.sandbox.window.KikuchiStructure.label(linkedScene(h).directionIndices));
   structureEvent(h,'crystal-pip-open','click');
   assert.equal(card.parentElement,h.el('crystal-dialog-slot'));
   structureEvent(h,'structure-lock','click');chooseColumn(h);
   const snapshot=()=>JSON.stringify({q:h.probe.q,reference:view.reference,column:view.columnSelection,active:view.activeAtomId});
   const before=snapshot();
   structureEvent(h,'crystal-dialog-close','click');
   assert.equal(card.parentElement,h.el('crystal-pip-slot'));assert.equal(snapshot(),before);
   // A compact Canvas tap must not perform precise atom selection.
   structureEvent(h,'crystal-view','click',{clientX:71,clientY:64});assert.equal(snapshot(),before);
   assert.equal(h.el('crystal-pip-lock').hidden,false);
   const count=view.renderCount;
   structureEvent(h,'crystal-pip-open','click');
   assert(view.renderCount>count,'opening explicitly redraws for the larger Canvas');
   assert.equal(snapshot(),before);checkDepthReadout(h);linkedScene(h);
   h.pipMedia.matches=false;h.pipMedia.handler();
   assert.equal(card.parentElement,h.el('structure-card-home'));assert.equal(snapshot(),before);
   h.pipMedia.matches=true;h.pipMedia.handler();
   assert.equal(card.parentElement,h.el('crystal-pip-slot'));assert.equal(snapshot(),before);
   assert.equal(canvas.parentElement,card);
  }
  structureEvent(h,'viewer','keydown',{key:'ArrowLeft'});linkedScene(h);
  assert.equal(h.el('crystal-pip-direction').textContent,'自由取向');
  assert.equal(h.el('crystal-pip-lock').hidden,false,'a free view retains its independent locked reference');
  await h.el('share').handlers.click();const url=new URL(h.clipboard);
  assert(url.searchParams.has('svref'));assert(url.searchParams.has('svatoms'));
  restored=harness({hcp:true,full:!full,pip:true,query:url.search});await restored.ready();
  closeVector(restored.probe.q,h.probe.q,2e-6);
  const target=restored.probe.crystalView;
  assert.equal(JSON.stringify(target.reference),JSON.stringify(view.reference));
  assert.equal(JSON.stringify(target.columnSelection),JSON.stringify(view.columnSelection));
  assert.equal(target.activeAtomId,view.activeAtomId);linkedScene(restored);
  assert.equal(restored.el('structure-card').parentElement,restored.el('crystal-pip-slot'));
  structureEvent(restored,'crystal-pip-open','click');checkDepthReadout(restored);
 }finally{h.close();if(restored)restored.close();}
});

for(const full of [false,true]){
 const name=full?'full':'lite';
 test(name+' ordinary HCP shares do not invent a comparison, and tapping or pinching preserves an explicit one',async()=>{
  const h=harness({hcp:true,full,query:'?crystal=HCP&q=1e308,1e308,1e308,1e308'});
  try{
   await h.ready();
   assert.equal(h.probe.model,'HCP');
   assert.equal(h.probe.activePair.id,'normal');
   assert.equal(h.probe.comparisonActive,false);
   await h.el('share').handlers.click();
   assert(!new URL(h.clipboard).searchParams.has('compare'));
   h.el('compare-crystal').handlers.click();
   await h.ready();
   const q=h.probe.q.slice(),events=h.el('viewer').handlers;
   const side=h.probe.visible.find(f=>f.i!==h.probe.selected&&f.normal[2]>.15);
   const [x,y]=side.screen.reduce((p,b)=>p.map((v,i)=>v+b[i]/side.screen.length),[0,0]);
   events.pointerdown(pointerEvent(1,x,y));
   events.pointerup(pointerEvent(1,x,y,'pointerup'));
   await h.ready();
   assert.equal(h.probe.selected,side.i);
   events.pointerdown(pointerEvent(1,100,100));
   events.pointerdown(pointerEvent(2,200,100));
   events.pointermove(pointerEvent(2,220,100,'pointermove'));
   events.pointerup(pointerEvent(2,220,100,'pointerup'));
   events.pointerup(pointerEvent(1,100,100,'pointerup'));
   h.flush();
   closeVector(h.probe.q,q);
   assert.equal(h.probe.comparisonActive,true);
   assert.equal(h.buttons.views[2].getAttribute('aria-pressed'),'true');
   await h.el('share').handlers.click();
   const shared=new URL(h.clipboard);
   assert.equal(shared.searchParams.get('compare'),'normal');
   assert.equal(shared.searchParams.get('zoom'),'120');
  }finally{h.close();}
 });

 test(name+' offline view switch preserves the file location, while sharing omits the private path',async()=>{
  const h=harness({hcp:true,full,origin:'file:///private/project/',query:'?crystal=HCP'});
  try{
   await h.ready();
   h.el('structure-lock').handlers.click();
   h.el('render-mode-link').handlers.click();
   const mode=new URL(h.el('render-mode-link').href);
   assert.equal(mode.protocol,'file:');
   assert.equal(mode.pathname,'/private/project/'+(full?'index-lite.html':'index-drawings.html'));
   await h.el('share').handlers.click();
   const link=new URL(h.clipboard);
   assert.equal(link.origin,'https://abigalelu.github.io');
   assert.equal(link.pathname,'/kikuchi-sphere-interactive/'+(full?'index-drawings.html':'index-lite.html'));
   assert.equal(link.searchParams.get('svref'),'0,0,0,1');
   assert.equal(link.search,mode.search);
  }finally{h.close();}
 });
}

test('the 78 signed viewing axes have distinct, in-bounds triad labels and edition-independent roll',async()=>{
 const h=harness({hcp:true,full:true,traceStructure:true});
 try {
  await h.ready();
  for(const button of h.buttons.models){
   button.handlers.click();await h.ready();
   // Enter from a different face so even HCP's initial [0001] is freshly drawn.
   h.el('face-picker').handlers.change({target:{value:'25'}});h.flush();
   const orientations=[];
   for(let i=0;i<26;i++){
    h.structureCalls.length=0;
    h.el('face-picker').handlers.change({target:{value:String(i)}});h.flush();
    orientations.push(h.probe.q.slice());
    const labels=h.structureCalls.filter(c=>c.method==='fillText').map(c=>c.args).slice(-3);
    assert.equal(labels.length,3,button.dataset.model+' '+i);
    for(const [j,[,x,y]] of labels.entries()){
     assert(x>=9 && x<=271 && y>=7 && y<=233);
     assert(labels.slice(0,j).every(([,u,v])=>Math.abs(x-u)>=13||Math.abs(y-v)>=11));
    }
   }
   if(button.dataset.model==='HCP')continue;
   h.buttons.editions[1].handlers.click();await h.ready();
   for(let i=0;i<26;i++){
    h.el('face-picker').handlers.change({target:{value:String(i)}});h.flush();
    closeVector(h.probe.q,orientations[i]);
   }
   h.buttons.editions[0].handlers.click();await h.ready();
  }
 }finally{h.close();}
});

test('full viewer cancels stale work, falls back to PNG, releases the old set, retries and clears on pagehide',async()=>{
 const h=harness({hcp:true,full:true,delay:5,rejectWebP:true});
 try{
  h.buttons.models[2].handlers.click();await h.ready();
  assert(h.aborted>=26);assert.equal(h.active.size,26);
  assert([...h.active].every(image=>image.file.endsWith('.png')));
  const first=[...h.active];
  h.faults.add('.png');
  h.buttons.models[1].handlers.click();
  assert(first.every(image=>image.disposed));
  await until(()=>!h.el('retry').hidden);
  assert.equal(h.active.size,0);
  h.faults.clear();h.el('retry').handlers.click();await h.ready();
  assert.equal(h.active.size,26);
  assert.equal(h.probe.model,'BCC');
 }finally{h.close();assert.equal(h.active.size,0);}
});

test('if the optional HCP atlas fails the two cubic drawings still work',async()=>{
 const h=harness({hcp:true,query:'?crystal=HCP&q=0,0,0,1&face=3&svatoms=0:0:0:0',missingScript:'model-hcp.js'});
 try{
  await h.ready();
  assert.equal(h.probe.model,'FCC');
  assert.equal(h.buttons.models[2].disabled,true);
  assert.equal(h.probe.crystalView.columnSelection,null);
  assert.equal(linkedScene(h).directionIndices,null);
  h.buttons.models[1].handlers.click();await h.ready();
  assert.equal(linkedScene(h).crystal,'BCC');
 }finally{h.close();}
});

test('rotation with unchanged column membership reuses the selector and maps every option to its current sites',async()=>{
 const h=harness({hcp:true,full:true});
 try{
  await h.ready();
  const select=h.el('structure-column'),nodes=[...select.children];
  const ids=()=>select.children.slice(1).map(o=>linkedScene(h).columns[Number(o.value)].atoms.map(a=>a.id).sort().join(','));
  const original=ids(),firstOrder=select.children.map(o=>o.value);
  const events=h.el('viewer').handlers;
  events.pointerdown(pointerEvent(1,130,130));
  events.pointermove(pointerEvent(1,193,142,'pointermove'));h.flush();
  assert.deepEqual(ids(),original);
  assert.notDeepEqual(select.children.map(o=>o.value),firstOrder);
  assert(select.children.every((node,i)=>node===nodes[i]));
 }finally{h.close();}
});

// Spatial teaching controls use the same real viewer and native Canvas harness.
function advance(h,time){
  const frames=[...h.frames.values()];
  h.frames.clear();
  frames.forEach(fn=>fn(time));
}
function saveSpatial(h,name,canvas='crystal-view'){
  const dir=path.join(root,'validation/spatial');
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,name+'.png'),h.surfaces[canvas].toBuffer('image/png'));
}
function selectedState(h) {
  const view=h.probe.crystalView;
  return JSON.stringify([h.probe.q,h.probe.selected,h.probe.zoom,h.probe.comparisonActive,view.reference,view.columnSelection,view.activeAtomId]);
}
for(const full of [false,true]){
 const renderer=full?'full':'lite';
 test(renderer+' press and release transports one shared pose, with exact return even during interruptions',async()=>{
  const h=harness({hcp:true,full,traceStructure:true});
  try{
   await h.ready();
   for(const model of ['FCC','BCC','HCP']){
    const s=await structurePreset(h,model);
    assert(h.el('peek-tools').hidden);
    structureEvent(h,'structure-lock','click');
    const column=s.columns.find(c=>Math.hypot(...c.view.slice(0,2))<1e-8);
    structurePointer(h,column);
    assert(!h.el('peek-tools').hidden);
    const before=selectedState(h),q=h.probe.q.slice();
    const hold=()=>structureEvent(h,'peek','pointerdown',{pointerId:45});
    hold();advance(h,100);advance(h,330);
    assert.notDeepEqual(h.probe.q,q);
    const first=h.probe.q.slice();
    for(let i=1;i<=5;i++){
      advance(h,330+i*56);
      const scene=h.probe.crystalView.current;
      closeVector(h.probe.rotate(scene.viewAxis),[0,0,1]);
      for(const a of scene.atoms)closeVector(a.view,h.probe.rotate(C.sub(a.position,scene.geometry.center)));
    }
    const view=h.probe.crystalView;
    assert.equal(h.sandbox.window.KikuchiStructure.columnView(view.current,view.columnSelection).coincident,false);
    if(model==='HCP'){
      saveSpatial(h,'held-'+renderer);
      assert.equal(view.current.columns.length,17);
    }
    structureEvent(h,'peek','pointerup',{pointerId:45});
    structureEvent(h,'peek','lostpointercapture',{pointerId:45});
    advance(h,650);advance(h,880);closeVector(first,h.probe.q);advance(h,1150);h.flush();
    assert.equal(selectedState(h),before);
    assert.equal(h.el('peek')['aria-pressed'],'false');
    for(const action of ['pointercancel','lostpointercapture','blur','share']){
      hold();advance(h,1200);advance(h,1360);
      if(action==='share'){
        await h.el('share').handlers.click();
        closeVector(new URL(h.clipboard).searchParams.get('q').split(',').map(Number),q,2e-6);
      }else structureEvent(h,'peek',action,{pointerId:45});
      h.flush();assert.equal(selectedState(h),before);
    }
    structureEvent(h,'peek','keydown',{key:' '});advance(h,2000);advance(h,2100);
    structureEvent(h,'peek','keyup',{key:' '});advance(h,2101);advance(h,2301);h.flush();
    assert.equal(selectedState(h),before);
   }
  }finally{h.close();}
 });

 test(renderer+' explicit comparison shows two registered projections, filled sites, layer restore and safe exit',async()=>{
  const h=harness({query:'?crystal=HCP&layer=3',hcp:true,full});
  let restored;
  try{
   await h.ready();assert(h.el('layer-tools').hidden);assert(h.el('layer-reading').hidden);
   h.el('compare-crystal').handlers.click();await h.ready();
   assert(!h.el('layer-tools').hidden);assert(h.el('layer-reading').hidden);
   structureEvent(h,'structure-lock','click');chooseColumn(h);
   const before=selectedState(h);
   for(const i of [1,2,3]){
     structureEvent(h,'layer-'+i,'click');h.flush();
     assert.equal(h.el('layer-'+i)['aria-pressed'],'true');
     assert.equal(selectedState(h),before);
     const surface=h.surfaces['crystal-view'],c=surface.getContext('2d');
     const sample=(x,y)=>c.getImageData(x,y,1,1).data;
     // Unit origin projects to the HCP centre, filled for A but hollow for B.
     const sampleY=Math.floor((120+12)*1.5);
     assert.equal(sample(315,sampleY)[3]>220,i!==2);
     assert.equal(sample(105,sampleY)[3]>220,i===1);
     if(!full)saveSpatial(h,'layer-'+i);
   }
   await h.el('share').handlers.click();const url=new URL(h.clipboard);
   assert.equal(url.searchParams.get('layer'),'3');
   restored=harness({hcp:true,full:!full,query:url.search});await restored.ready();
   assert.match(restored.el('layer-result').textContent,/C 位.*A 位/);
   assert.equal(restored.el('layer-3')['aria-pressed'],'true');
   structureEvent(h,'layer-0','click');assert.equal(selectedState(h),before);
   structureEvent(h,'layer-2','click');
   h.el('compare-crystal').handlers.click();await h.ready();
   assert.equal(h.el('layer-2')['aria-pressed'],'true');
   structureEvent(h,'viewer','keydown',{key:'ArrowRight'});h.flush();
   assert(h.el('layer-reading').hidden);assert(h.el('layer-tools').hidden);
  }finally{h.close();restored?.close();}
 });

 test(renderer+' direct HCP line selection preserves face taps, signed geometry, lock and shared selection',async()=>{
  const h=harness({query:'?crystal=HCP',hcp:true,full,width:600,height:620});let restored;
  try{
    await h.ready();const events=h.el('viewer').handlers;
    const tap=(x,y)=>{events.pointerdown(pointerEvent(14,x,y));events.pointerup(pointerEvent(14,x,y,'pointerup'));h.flush()};
    structureEvent(h,'structure-lock','click');h.flush();
    const before=selectedState(h);
    tap(300,310);assert(h.el('band-reading').hidden);
    tap(314,310);assert(h.el('band-reading').hidden,'the [0001] label remains a face target');
    tap(367,310);assert(!h.el('band-reading').hidden);
    assert.equal(h.el('band-picker').value,'HCP:0,1,-1,0');
    assert.match(h.el('band-explain').textContent,/成线/);
    assert.equal(selectedState(h),before);
    const surface=h.surfaces.viewer;
    const pixels=surface.getContext('2d');
    // [0001] is the labelled centre; even the negative sign masks are copied
    // from the original render. A clear stretch of the same line stays teal.
    const dpr=surface.width/600;
    function strongest(a,b){
      let contrast=0;
      for(let x=Math.round(a*dpr);x<Math.round(b*dpr);x++){
        const [r,g]=pixels.getImageData(x,310*dpr,1,1).data;
        contrast=Math.max(contrast,g-r);
      }
      return contrast;
    }
    assert(strongest(284,316)<20);
    assert(strongest(352,370)>70);
    tap(367,310);assert(h.el('band-reading').hidden);
    tap(367,310);
    events.pointerdown(pointerEvent(4,300,310));events.pointermove(pointerEvent(4,300,230,'pointermove'));
    events.pointerup(pointerEvent(4,300,230,'pointerup'));h.flush();
    assert.match(h.el('band-explain').textContent,/斜对/);
    assert.equal(h.el('band-picker').value,'HCP:0,1,-1,0');
    saveSpatial(h,'band-'+renderer,'viewer');saveSpatial(h,'section-'+renderer);
    await h.el('share').handlers.click();const url=new URL(h.clipboard);
    assert.equal(url.searchParams.get('band'),'HCP:0,1,-1,0');
    restored=harness({hcp:true,full:!full,query:url.search});await restored.ready();
    assert.match(restored.el('band-plane').textContent,/柱面/);
    assert.match(restored.el('band-explain').textContent,/斜对/);
    structureEvent(h,'band-exit','click');h.flush();
    assert.match(h.el('structure-plane').textContent,/锁定.*0001/);
    structureEvent(h,'band-picker','change',{target:{value:'HCP:0,0,0,1'}});h.flush();
    assert.match(h.el('structure-plane').textContent,/0002.*0001.*消光/);
    h.buttons.models[0].handlers.click();await h.ready();
    assert(h.el('band-reading').hidden);assert(!h.el('band-tools').hidden);
    assert.equal(h.el('band-picker').value,'');
    await h.el('share').handlers.click();assert(!new URL(h.clipboard).searchParams.has('band'));
  }finally{h.close();restored?.close();}
 });
}
for(const full of [false,true])for(const crystal of ['FCC','BCC']){
 test((full?'full ':'lite ')+crystal+' actual line tap, order, lock, reading and restore across renderers',async()=>{
  const h=harness({hcp:true,full,width:600,height:620,query:'?crystal='+crystal+'&q=0,0,0,1&face=17'});
  let restored;
  try{
    await h.ready();
    const picker=h.el('band-picker'),events=h.el('viewer').handlers;
    const tap=(x,y)=>{
      events.pointerdown({...pointerEvent(41,x,y),pointerType:'touch'});
      events.pointerup({...pointerEvent(41,x,y,'pointerup'),pointerType:'touch'});
      h.flush();
    };
    const fcc=crystal==='FCC';
    assert(!h.el('band-tools').hidden);
    assert(h.el('band-teaching').hidden);
    const groups=picker.children.slice(1);
    assert.equal(groups.length,fcc?5:7);
    assert.equal(groups.flatMap(g=>g.children).length,fcc?37:73);
    assert(groups.find(g=>g.label===(fcc?'{220}':'{110}')+' 反射').children.some(o=>o.value===crystal+':1,1,0'));
    structureEvent(h,'structure-lock','click');h.flush();
    const before=selectedState(h);
    tap(319,310);tap(361,310);
    assert(h.el('band-reading').hidden,'both central and shifted small labels are face targets');
    tap(338,348);
    assert.equal(picker.value,crystal+':1,1,0');
    assert.match(h.el('band-plane').textContent,/晶面 \(110\)/);
    assert.match(h.el('band-explain').textContent,/成线/);
    assert.match(h.el('structure-plane').textContent,fcc?/220.*110.*消光/:/代表反射 \(110\)/);
    if(!fcc)assert.doesNotMatch(h.el('structure-plane').textContent,/消光/);
    assert.equal(selectedState(h),before);
    for(const canvas of [h.surfaces.viewer,h.surfaces['face-preview']]){
      const sphere=canvas===h.surfaces.viewer,scale=canvas.width/600;
      const pixels=canvas.getContext('2d');
      function orange(offset){
        const x=Math.round(sphere?(300+offset)*scale:256+offset);
        const y=Math.round(sphere?(310+offset)*scale:256+offset);
        const [r,,b]=pixels.getImageData(x,y,1,1).data;
        return r-b;
      }
      assert(orange(0)<40,'main label stays readable');
      assert(orange(sphere?38:115)>100,'actual selected segment has the legend colour');
    }
    tap(338,348);assert(h.el('band-reading').hidden);
    tap(338,348);structureEvent(h,'viewer','keydown',{key:'ArrowRight'});h.flush();
    assert.match(h.el('band-explain').textContent,/斜对/);
    await h.el('share').handlers.click();
    const url=new URL(h.clipboard);assert.equal(url.searchParams.get('band'),crystal+':1,1,0');
    restored=harness({hcp:true,full:!full,pip:true,query:url.search});await restored.ready();
    assert.equal(restored.el('band-picker').value,picker.value);
    assert.equal(restored.el('structure-plane').textContent,h.el('structure-plane').textContent);
    assert.equal(restored.el('band-explain').textContent,h.el('band-explain').textContent);
    structureEvent(h,'viewer','keydown',{key:'Escape'});h.flush();
    assert.match(h.el('structure-plane').textContent,/锁定.*001/);
    structureEvent(h,'band-picker','change',{target:{value:crystal+':1,1,1'}});h.flush();
    assert.match(h.el('structure-plane').textContent,fcc?/代表反射 \(111\)/:/222.*111.*消光/);
    h.buttons.models[fcc?1:0].handlers.click();await h.ready();
    assert.equal(picker.value,'');assert(h.el('band-reading').hidden);
    assert.equal(picker.children.length,fcc?8:6);
  }finally{h.close();restored?.close();}
 });
}

test('Day remains a scan. Switching to Strict keeps pose and unlocking a band never leaks into Day',async()=>{
 const h=harness({hcp:true,pip:true,query:'?crystal=BCC&edition=day&q=0,0,0,1&face=17&zoom=125&band=BCC:1,1,0'});
 try{
  await h.ready();
  assert(h.el('band-tools').hidden);assert(!h.el('band-teaching').hidden);
  assert(h.el('band-reading').hidden);
  const before=selectedState(h);
  structureEvent(h,'band-teaching','click');await h.ready();
  assert.equal(selectedState(h),before);assert.equal(h.probe.key,'BCC_original');
  structureEvent(h,'band-picker','change',{target:{value:'FCC:1,1,0'}});h.flush();
  assert(h.el('band-reading').hidden);
  structureEvent(h,'band-picker','change',{target:{value:'BCC:1,1,0'}});h.flush();
  assert(!h.el('band-reading').hidden);
  h.buttons.editions[1].handlers.click();await h.ready();
  assert(h.el('band-reading').hidden);assert(h.el('band-tools').hidden);
  await h.el('share').handlers.click();assert(!new URL(h.clipboard).searchParams.has('band'));
  assert.equal(selectedState(h),before);
 }finally{h.close();}
});

test('PiP and reduced motion preserve comparison, band and actual layer visibility',async()=>{
 const h=harness({hcp:true,pip:true,reducedMotion:true,query:'?crystal=HCP&compare=normal&band=HCP:0,1,-1,0&layer=3'});
 try{
  await h.ready();assert(h.el('layer-reading').hidden);assert(!h.el('band-reading').hidden);
  structureEvent(h,'crystal-pip-open','click');
  structureEvent(h,'layer-3','click');h.flush();
  assert(h.el('band-reading').hidden);assert.equal(h.el('band-picker').value,'');
  structureEvent(h,'crystal-dialog-close','click');h.flush();
  assert.match(h.el('crystal-pip-direction').textContent,/3.*A/);
  structureEvent(h,'crystal-pip-open','click');
  structureEvent(h,'layer-0','click');chooseColumn(h);
  const saved=selectedState(h);
  structureEvent(h,'peek','pointerdown',{pointerId:2});advance(h,50);
  assert.notEqual(selectedState(h),saved);
  structureEvent(h,'crystal-dialog-close','click');h.flush();
  assert.equal(selectedState(h),saved);assert.equal(h.el('peek')['aria-pressed'],'false');
 }finally{h.close();}
});

test('Vector overview avoids all three teaching atlas transfers and retains the lossless detail per face',async()=>{
 const h=harness({hcp:true,vector:true});
 try {
   await h.ready();
   assert.equal(h.active.size,1);
   assert.equal(h.requests.length,1);
   assert.match(h.requests[0],/original-fcc\/face-\d+.webp$/);
   const asset=h.requests[0];
   assert(fs.statSync(path.join(root,asset)).size<20000);
   h.save('vector-overview-fcc');
   for(const model of [1,0]) {
     h.buttons.models[model].handlers.click();await h.ready();
     assert.equal(h.active.size,1);
     assert(!h.requests.some(file=>file.includes('/atlas.')));
     h.el('spin').handlers.click();h.flush();
     assert.equal(h.active.size,0);
     assert(h.surfaces.viewer.getContext('2d').getImageData(293,360,1,1).data[3]>0);
     h.el('spin').handlers.click();
   }
   h.buttons.editions[1].handlers.click();await h.ready();
   assert.equal(h.active.size,2);
   assert(h.requests.some(file=>file.includes('new-fcc/atlas.webp')));
   h.buttons.models[2].handlers.click();await h.ready();
   assert.equal(h.active.size,1);
   assert(!h.requests.some(file=>file.includes('hcp/atlas.webp')));
   assert(h.requests.some(file=>file.includes('hcp/face-00.webp')));
 } finally {h.close();assert.equal(h.active.size,0);}
});
test('Without PDF paths, the existing bitmap and JPEG fallback stay available',async()=>{
 const h=harness({vector:true,missingScript:'overview-paths.js',rejectWebP:true});
 try{await h.ready();assert.equal(h.active.size,2);assert(h.requests.some(p=>p.endsWith('atlas.jpg')));}
 finally{h.close();}
});

const linkAxis = (h,id,mode) => h.probe.rotate(C.unit(C.direction(id,A.correspondence[id][mode])));
for(const full of [false,true]){
 const name=(full?'full':'lite')+' orientation link ';
 test(name+'keeps arbitrary roll, zoom and both signed axes from every crystal, including quick A-B-C-A',async()=>{
  const h=harness({hcp:true,full,vector:true,query:'?crystal=BCC&q=0.25,-0.43,0.28,0.8&zoom=167'});
  try{
   await h.ready();
   const q=h.probe.q.slice(),z=linkAxis(h,'BCC','normal'),x=linkAxis(h,'BCC','dense');
   h.el('link-views').handlers.click();
   assert(h.probe.linked);assert.equal(h.el('link-tools').hidden,false);
   for(const i of [2,0,1,0,2,1]){
    h.buttons.models[i].handlers.click();await h.ready();
    linkedScene(h);
    closeVector(linkAxis(h,h.probe.model,'normal'),z);
    closeVector(linkAxis(h,h.probe.model,'dense'),x);
    assert.equal(h.probe.zoom,1.67);
   }
   for(const i of [0,2,1])h.buttons.models[i].handlers.click();
   await h.ready();closeVector(h.probe.q,q,1e-12);
   h.el('link-views').handlers.click();
   h.buttons.models[0].handlers.click();await h.ready();
   assert(!h.probe.linked);closeVector(h.probe.q,q);
  }finally{h.close();}
 });
 test(name+'maps locked references and the basal band to allowed local orders, including restore',async()=>{
  const h=harness({hcp:true,query:'?crystal=HCP',full,vector:true});let other;
  try {
   await h.ready();h.el('structure-lock').handlers.click();h.el('link-views').handlers.click();
   h.el('band-picker').handlers.change({target:{value:'HCP:0,0,0,1'}});h.flush();
   const ids=['FCC','BCC','HCP'];
   for (const i of [0,1,2,1]){
    h.buttons.models[i].handlers.click();await h.ready();
    const scene=linkedScene(h),id=ids[i],key=A.correspondence[id].normal.join();
    assert.equal(scene.directionIndices.join(),key);
    assert.equal(h.probe.crystalView.reference.indices.join(),key);
    assert.equal(h.probe.band.id,id+':'+key);
    assert.deepEqual(ids.map(item=>h.el('pair-'+item).textContent),['[111]','[110]','[0001]']);
    assert.equal(h.probe.band.reflection.join(),id==='HCP'?'0,0,0,2':key);
    assert.equal(h.el('layer-tools').hidden,id==='BCC');
   }
   h.el('viewer').handlers.keydown({key:'ArrowRight',preventDefault(){}});
   await h.el('share').handlers.click();const link=new URL(h.clipboard);
   assert.equal(link.searchParams.get('align'),'1');
   assert.deepEqual(ids.map(item=>h.el('pair-'+item).textContent),['面心立方','体心立方','六方密排']);
   other=harness({hcp:true,full:!full,query:link.search,vector:true});
   await other.ready();assert(other.probe.linked);closeVector(other.probe.q,h.probe.q,2e-6);
   other.buttons.models[2].handlers.click();await other.ready();
   assert.equal(other.probe.crystalView.reference.indices.join(),'0,0,0,1');
   assert.equal(other.probe.band.id,'HCP:0,0,0,1');
   other.el('band-clear').handlers.click();other.el('structure-lock').handlers.click();
   other.buttons.models[0].handlers.click();await other.ready();
   assert.equal(other.probe.crystalView.reference,null);assert.equal(other.probe.band,null);
  }finally{h.close();other?.close();}
 });
 test(name+'never invents a local reference when none is parallel and restores the original on return',async()=>{
   const h=harness({hcp:true,full,vector:true,query:'?crystal=FCC&q=0,0,0,1&align=1&svref=0,0,1&band=FCC:0,0,1'});
   let other;
   try{
    await h.ready();assert(h.probe.crystalView.reference);assert(h.probe.band);
    h.buttons.models[2].handlers.click();await h.ready();
    assert(!h.probe.crystalView.reference);assert(!h.probe.band);
    assert.match(h.el('link-status').textContent,/切回/);assert(!h.probe.crystalView.current.directionIndices);
    await h.el('share').handlers.click();
    other=harness({hcp:true,full:!full,vector:true,query:new URL(h.clipboard).search});await other.ready();
    other.buttons.models[0].handlers.click();await other.ready();
    assert.equal(other.probe.band.id,'FCC:0,0,1');
    assert.equal(other.probe.crystalView.reference.indices.join(),'0,0,1');
    closeVector(other.probe.q,[0,0,0,1],2e-6);
   }finally{h.close();other?.close();}
 });
 test(name+'same signed tilt from every frame and Day stays in the cubic pair only', async()=>{
   const h=harness({hcp:true,full,vector:true,query:'?crystal=FCC&align=1&edition=day&q=.22,.11,.45,.6'});
   try {
    await h.ready();h.el('link-normal').handlers.click();await h.ready();
    const x=linkAxis(h,'FCC','dense');
    for (const i of [1,2,0]){
     h.buttons.models[i].handlers.click();await h.ready();
     const id=h.probe.model;
     assert.equal(h.probe.key,id==='HCP'?'HCP_original':id);
     closeVector(linkAxis(h,id,'normal'),C.Z);closeVector(linkAxis(h,id,'dense'),x);
     assert.equal(h.el('link-normal')['aria-pressed'],'true');
     const q=h.probe.q.slice();h.el('link-normal').handlers.click();h.flush();closeVector(h.probe.q,q,1e-10);
     h.el('link-dense').handlers.click();h.flush();closeVector(linkAxis(h,id,'dense'),C.Z);
     assert.deepEqual(['FCC','BCC','HCP'].map(key=>h.el('pair-'+key).textContent),['[11̅0]','[11̅1]','[112̅0]']);
     h.el('link-normal').handlers.click();h.flush();closeVector(linkAxis(h,id,'dense'),x);
    }
   }finally{h.close();}
 });
}

test('full teaching page can be operated before all 26 faces load, recovers HD failures and releases memory',async()=>{
 const h=harness({hcp:true,vector:true,full:true,delay:35});
 try {
  assert(h.probe.ready);assert(!h.el('loading').hidden);assert(h.el('loading').classList.contains('loading-inline'));
  assert.equal(h.active.size,0);assert(h.requests[0].includes('face-15.webp'));
  h.buttons.views[2].handlers.click();h.flush();
  assert.equal(linkedScene(h).directionIndices.join(),'1,1,1');
  h.faults.add('face-03');h.faults.add('assets/fcc-03.png');
  await until(()=>!h.el('retry').hidden);
  assert(h.probe.ready);h.el('link-views').handlers.click();h.flush();
  assert(h.probe.linked);assert.match(h.el('loading-message').textContent,/部分高清图/);
  h.faults.clear();h.el('retry').handlers.click();await h.ready();
  assert.equal(h.active.size,26);
  h.buttons.models[2].handlers.click();
  assert.equal(h.active.size,0);assert(h.probe.ready);await h.ready();
  assert.equal(h.active.size,26);assert.equal(linkedScene(h).directionIndices.join(),'0,0,0,1');
  h.buttons.models[1].handlers.click();h.buttons.editions[1].handlers.click();
  assert(!h.probe.ready);await h.ready();
  assert(h.requests.some(f=>f.includes('new-bcc/atlas.webp')));
  assert.equal(h.active.size,26);assert(![...h.active].some(b=>b.file.includes('/atlas.')));
 }finally{h.close();assert.equal(h.active.size,0);}
});

for (const full of [false,true]) test((full?'full':'lite')+' remembers an FCC/HCP cut via BCC without assigning BCC close-packed layers',async()=>{
 const h=harness({hcp:true,full,vector:true,query:'?crystal=HCP&align=1&layer=3'});
 let restored;
 try{
  await h.ready();
  assert(!h.el('layer-reading').hidden);
  assert.equal(h.el('layer-3')['aria-pressed'],'true');
  h.buttons.models[1].handlers.click();await h.ready();
  assert(h.el('layer-tools').hidden&&h.el('layer-reading').hidden);
  assert.equal(h.probe.crystalView.current.crystal,'BCC');
  await h.el('share').handlers.click();
  const link=new URL(h.clipboard);
  assert.equal(link.searchParams.get('layer'),'3');
  restored=harness({hcp:true,full:!full,vector:true,query:link.search});await restored.ready();
  for(const viewer of [h,restored]){
   assert(viewer.el('layer-tools').hidden&&viewer.el('layer-reading').hidden);
   viewer.buttons.models[0].handlers.click();await viewer.ready();
   assert(!viewer.el('layer-reading').hidden);
   assert.equal(viewer.el('layer-3')['aria-pressed'],'true');
   viewer.buttons.models[1].handlers.click();await viewer.ready();
   viewer.el('viewer').handlers.keydown({key:'ArrowRight',preventDefault(){}});viewer.flush();
   await viewer.el('share').handlers.click();
   assert(!new URL(viewer.clipboard).searchParams.has('layer'));
   viewer.buttons.models[2].handlers.click();await viewer.ready();
   assert(viewer.el('layer-reading').hidden&&viewer.el('layer-tools').hidden);
  }
 }finally{h.close();restored?.close();}
});

test('Full Day requests its own atlas before the first four details and cancels queued work on a switch',async()=>{
 const h=harness({hcp:true,vector:true,full:true,query:'?edition=day&crystal=BCC&face=12',delay:45});
 try{
  assert.deepEqual(h.requests,['assets/lite/new-bcc/atlas.webp']);
  assert(!h.probe.ready);await until(()=>h.probe.ready);
  assert.equal(h.requests.length,5);assert(h.requests[1].endsWith('new-bcc/face-12.webp'));
  assert(h.requests.every(url=>url.includes('new-bcc/')));
  h.buttons.models[2].handlers.click();await h.ready();
  assert.equal(h.requests.filter(url=>url.includes('new-bcc/')).length,5);
  assert.equal(h.active.size,26);assert([...h.active].every(image=>image.file.includes('hcp/')));
 }finally{h.close();}
});

test('Full Day survives a failed atlas and eventually displays all original scan faces',async()=>{
 const h=harness({hcp:true,vector:true,full:true,query:'?edition=day&crystal=FCC',delay:3});
 try{
  h.faults.add('/atlas.');await h.ready();
  assert(h.requests.every(url=>url.includes('new-fcc/')));
  assert.equal(h.active.size,26);assert(![...h.active].some(b=>b.file.includes('/atlas.')));
 }finally{h.close();}
});
