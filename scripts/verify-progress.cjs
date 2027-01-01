const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../texture-loader-lite.js'),'utf8');
function setup(fetch){const timers=new Map(),events=[];let id=0;const window={location:{protocol:'https:'}};const context={window,fetch,AbortController,DOMException,Blob,Date,setTimeout:(f,ms)=>{timers.set(++id,{f,ms});return id;},clearTimeout:i=>timers.delete(i),createImageBitmap:async blob=>({width:1,height:1,close(){}})};vm.runInNewContext(source,context);return {slot:new window.KikuchiTextureSlot(),timers,events,window};}
test('streamed bytes report real totals then decode, and clear waiting timers',async()=>{
 const h=setup(async()=>({ok:true,headers:new Headers({'Content-Length':'6'}),body:new ReadableStream({start(c){c.enqueue(new Uint8Array(2));c.enqueue(new Uint8Array(4));c.close();}})}));
 await h.slot.load('a',null,p=>h.events.push(p));const end=h.events.at(-1);assert.equal(end.phase,'decode');assert.equal(end.loaded,6);assert.equal(end.total,6);assert.equal(h.timers.size,0);h.slot.clear();
});
test('unknown length stays indeterminate and fallback restarts its own byte count',async()=>{
 const h=setup(async url=>url==='bad'?{ok:false,status:503}:{ok:true,headers:new Headers(),body:new ReadableStream({start(c){c.enqueue(new Uint8Array(3));c.close();}})});
 await h.slot.load('bad','good',p=>h.events.push(p));assert(h.events.some(p=>p.fallback));assert.equal(h.events.at(-1).total,0);assert.equal(h.events.at(-1).loaded,3);h.slot.clear();
});
test('stalled request reports waiting; cancellation prevents stale progress and releases timers',async()=>{
 const h=setup((url,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('cancelled','AbortError')))));
 const request=h.slot.load('slow',null,p=>h.events.push(p));[...h.timers.values()].find(t=>t.ms===5000).f();assert.equal(h.events.at(-1).phase,'stalled');h.slot.clear();assert.equal(await request,null);assert.equal(h.timers.size,0);
});

const earlySource=fs.readFileSync(require('node:path').join(__dirname,'../index-drawings.html'),'utf8')
  .match(/<script id="early-day-scan">([\s\S]+?)<\/script>/)[1];
function early(search,fetch,protocol='https:'){
 const h=setup(fetch),location={protocol,search};
 Object.assign(h.window,{fetch,location,AbortController});
 vm.runInNewContext(earlySource,{window:h.window,location,URLSearchParams,fetch,AbortController});
 return h;
}
const response=()=>({ok:true,headers:new Headers(),blob:async()=>new Blob(['webp'])});
test('Day bookmarks start only their own scan early and consume it just once',async()=>{
 for(const id of ['FCC','BCC']){
  const urls=[],h=early('?edition=day&crystal='+id,async url=>{urls.push(url);return response();});
  const file='assets/lite/new-'+id.toLowerCase()+'/atlas.webp';
  assert.deepEqual(urls,[file]);
  await h.slot.load(file,'second-url',p=>h.events.push(p));
  assert.deepEqual(urls,[file]);assert.equal(h.window.kikuchiPendingScan,undefined);
  assert(h.slot.image);assert.equal(h.events.at(-1).phase,'decode');h.slot.clear();
 }
 for(const [query,protocol] of [[''],['?crystal=BCC'],['?crystal=HCP&edition=day'],['?edition=day','file:']]){
  const h=early(query,()=>{throw Error('unexpected download');},protocol);
  assert.equal(h.window.kikuchiPendingScan,undefined);
 }
});
test('Cancel the real pending scan when switching, retain fallback if the early scan was blocked',async()=>{
 const h=early('?edition=day',async (url,{signal})=>new Promise((resolve,reject)=>{
  signal.addEventListener('abort',()=>reject(new DOMException('cancelled','AbortError')));
 }));
 const {url,request}=h.window.kikuchiPendingScan;
 const work=h.slot.load(url,null,p=>h.events.push(p));h.slot.clear();
 assert.equal(await work,null);assert(request.signal.aborted);assert.equal(h.timers.size,0);
 const urls=[];
 const failed=early('?edition=day',async url=>{
  urls.push(url);if(url.endsWith('.webp'))throw new Error('offline');return response();
 });
 await failed.slot.load(url,'second.jpg');
 assert.deepEqual(urls,[url,'second.jpg']);assert(failed.slot.image);failed.slot.clear();
 const abandoned=early('?edition=day',async()=>response()),initial=abandoned.window.kikuchiPendingScan;
 await abandoned.slot.load('different.webp',null);assert(initial.request.signal.aborted);
 abandoned.slot.clear();
});
