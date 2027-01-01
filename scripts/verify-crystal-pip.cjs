// Presentation tests use the shipped adapter and a DOM facade. Crystal maths
// remain in verify-crystal-structure.cjs; moving a view must never invoke them.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const S=require('../science/crystal-structure.js');
const root=path.resolve(__dirname,'..');
const adapterSource=fs.readFileSync(path.join(root,'crystal-pip.js'),'utf8');

function fixture({mobile=false,dialogSupported=true,mediaSupported=true,legacyMedia=false}={}){
  const elements=new Map(),events=[],redraws=[],scientificCalls=[];
  let focused=null;
  class Element{
    constructor(id){
      this.id=id;this.children=[];this.parentElement=null;this.hidden=false;this.textContent='';
      this.attributes=new Map();this.listeners=new Map();
      const classes=new Set();
      this.classList={add:name=>classes.add(name),remove:name=>classes.delete(name),contains:name=>classes.has(name),toggle(name,force){
        const present=force===undefined?!classes.has(name):Boolean(force);
        if(present)classes.add(name);else classes.delete(name);return present;
      }};
    }
    append(child){
      if(child.parentElement){const siblings=child.parentElement.children;siblings.splice(siblings.indexOf(child),1);}
      this.children.push(child);child.parentElement=this;
    }
    setAttribute(name,value){this.attributes.set(name,String(value));}
    getAttribute(name){return this.attributes.has(name)?this.attributes.get(name):null;}
    addEventListener(type,listener){if(!this.listeners.has(type))this.listeners.set(type,[]);this.listeners.get(type).push(listener);}
    dispatch(type,detail={}){
      const event={target:this,currentTarget:this,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},...detail};
      for(const listener of this.listeners.get(type)||[])listener(event);
      return event;
    }
    focus(options){focused=this;this.lastFocusOptions=options;}
    getBoundingClientRect(){return {left:100,top:80,right:340,bottom:600,width:240,height:520};}
  }
  const ids=['body','structure-card-home','structure-card','crystal-view','crystal-pip','crystal-pip-slot','crystal-pip-open',
    'crystal-dialog','crystal-dialog-slot','crystal-dialog-close','crystal-pip-model','crystal-pip-direction','crystal-pip-lock'];
  for(const id of ids)elements.set(id,new Element(id));
  const el=id=>elements.get(id);
  el('body').append(el('structure-card-home'));el('structure-card-home').append(el('structure-card'));
  el('structure-card').append(el('crystal-view'));el('body').append(el('crystal-pip'));el('body').append(el('crystal-dialog'));
  el('crystal-pip').append(el('crystal-pip-slot'));el('crystal-pip').append(el('crystal-pip-open'));
  el('crystal-dialog').append(el('crystal-dialog-slot'));el('crystal-dialog').append(el('crystal-dialog-close'));
  el('crystal-pip').hidden=true;el('crystal-pip-lock').hidden=true;el('crystal-pip-open').setAttribute('aria-expanded','false');
  const dialog=el('crystal-dialog');dialog.open=false;dialog.modalCount=0;
  if(dialogSupported)dialog.showModal=()=>{assert.equal(dialog.open,false);dialog.open=true;dialog.modalCount++;};
  dialog.close=()=>{if(dialog.open){dialog.open=false;events.push(()=>dialog.dispatch('close'));}};
  dialog.escape=()=>{if(dialog.open&&!dialog.dispatch('cancel').defaultPrevented)dialog.close();};
  const media={matches:mobile,media:'',listeners:[]};
  const listen=handler=>media.listeners.push(handler);
  if(legacyMedia)media.addListener=listen;else media.addEventListener=(type,handler)=>{assert.equal(type,'change');listen(handler);};
  const quaternion=[.1,.2,.3,.9],reference={indices:[0,0,0,1],axis:[0,0,1]},tracked=['A:0','A:1'];
  const state=Object.freeze({quaternion:Object.freeze(quaternion),reference:Object.freeze(reference),tracked:Object.freeze(tracked)});
  const before=JSON.stringify(state),science=new Proxy({label:indices=>{scientificCalls.push('label');return S.label(indices);}},{get(target,key){
    assert(key==='label','presentation must not compute '+String(key));return target[key];
  }});
  const window={KikuchiStructure:science,state,scrollX:12,scrollY:137,scrolls:[],scrollTo(x,y){this.scrollX=x;this.scrollY=y;this.scrolls.push([x,y]);}};
  if(mediaSupported)window.matchMedia=query=>{media.media=query;return media;};
  const context={window,document:{body:el('body'),getElementById:el}};
  vm.runInNewContext(adapterSource,context,{filename:'crystal-pip.js'});
  const redraw=()=>redraws.push({parent:el('structure-card').parentElement.id,canvas:el('crystal-view')});
  const presentation=window.CrystalPiP.create(redraw);
  function flush(){while(events.length)events.shift()();}
  function assertUnchanged(){
    assert.equal(window.state,state);assert.equal(state.quaternion,quaternion);assert.equal(state.reference,reference);assert.equal(state.tracked,tracked);
    assert.equal(JSON.stringify(state),before);assert.equal(el('crystal-view').parentElement,el('structure-card'));
    assert.equal(el('structure-card').children.filter(child=>child.id==='crystal-view').length,1);
  }
  return {el,presentation,media,window,redraws,scientificCalls,flush,assertUnchanged,get focused(){return focused;},
    resize(matches){media.matches=matches;for(const handler of media.listeners)handler({matches});flush();},
    click(id,detail){el(id).dispatch('click',detail);flush();},
    escape(){dialog.escape();flush();}};
}

test('desktop retains the existing card and hides the mobile window',()=>{
  const h=fixture();assert(h.presentation);assert.equal(h.presentation.compact,false);
  assert.equal(h.el('structure-card').parentElement,h.el('structure-card-home'));assert.equal(h.el('crystal-pip').hidden,true);
  assert.equal(h.el('body').classList.contains('pip-mobile'),false);
  h.click('crystal-pip-open');assert.equal(h.el('crystal-dialog').open,false);
  assert.equal(h.scientificCalls.length,0);h.assertUnchanged();
});

test('mobile docks the same card and Canvas, requesting only a presentation redraw',()=>{
  const h=fixture({mobile:true});assert.equal(h.presentation.compact,true);assert.equal(h.el('crystal-pip').hidden,false);
  assert.equal(h.el('structure-card').parentElement,h.el('crystal-pip-slot'));assert.equal(h.el('structure-card-home').children.length,0);
  assert(h.redraws.length>0);assert(h.redraws.every(draw=>draw.canvas===h.el('crystal-view')));
  assert.equal(h.scientificCalls.length,0);h.assertUnchanged();
});

test('opening, closing and Escape preserve selection, identity, scroll position and focus',()=>{
  const h=fixture({mobile:true}),card=h.el('structure-card'),canvas=h.el('crystal-view');
  for(const close of [()=>h.click('crystal-dialog-close'),()=>h.escape()]){
    h.click('crystal-pip-open');assert.equal(h.presentation.compact,false);assert.equal(h.el('crystal-dialog').open,true);
    assert.equal(card.parentElement,h.el('crystal-dialog-slot'));assert.equal(canvas.parentElement,card);
    assert.equal(h.el('crystal-pip-open').getAttribute('aria-expanded'),'true');assert.equal(h.focused,h.el('crystal-dialog-close'));
    assert.equal(h.el('body').classList.contains('crystal-detail-open'),true);
    h.click('crystal-pip-open'); // A second activation cannot open a second modal or move another Canvas.
    h.window.scrollX=0;h.window.scrollY=400;close();
    assert.equal(h.presentation.compact,true);assert.equal(h.el('crystal-dialog').open,false);assert.equal(card.parentElement,h.el('crystal-pip-slot'));
    assert.equal(h.el('crystal-pip-open').getAttribute('aria-expanded'),'false');assert.equal(h.focused,h.el('crystal-pip-open'));
    assert.equal(h.focused.lastFocusOptions.preventScroll,true);assert.equal(h.el('body').classList.contains('crystal-detail-open'),false);
    assert.deepEqual([h.window.scrollX,h.window.scrollY],[12,137]);h.assertUnchanged();
  }
  assert.equal(h.el('crystal-dialog').modalCount,2);assert.equal(h.scientificCalls.length,0);
});

test('a breakpoint change closes an expanded view and restores the existing desktop card',()=>{
  const h=fixture({mobile:true});h.click('crystal-pip-open');h.resize(false);
  assert.equal(h.presentation.compact,false);assert.equal(h.el('crystal-dialog').open,false);
  assert.equal(h.el('structure-card').parentElement,h.el('structure-card-home'));assert.equal(h.el('crystal-pip').hidden,true);
  assert.equal(h.el('body').classList.contains('pip-mobile'),false);assert.equal(h.el('body').classList.contains('crystal-detail-open'),false);
  h.resize(true);assert.equal(h.presentation.compact,true);assert.equal(h.el('structure-card').parentElement,h.el('crystal-pip-slot'));
  h.resize(false);assert.equal(h.el('structure-card').parentElement,h.el('structure-card-home'));
  assert.equal(h.scientificCalls.length,0);h.assertUnchanged();
});

test('compact labels use the supplied true direction and lock status without inventing a nearest preset',()=>{
  const h=fixture({mobile:true});
  for(const [crystal,indices,reference] of [['FCC',[1,1,1],null],['BCC',[0,0,-1],null],['HCP',[1,0,-1,1],Object.freeze({indices:[0,0,0,1]})],['HCP',null,null]]){
    const scene=Object.freeze({crystal,directionIndices:indices&&Object.freeze(indices)}),saved=JSON.stringify(scene);
    h.presentation.update(scene,reference);
    const label=indices?S.label(indices):'自由取向';
    assert.equal(h.el('crystal-pip-model').textContent,crystal);assert.equal(h.el('crystal-pip-direction').textContent,label);
    assert.equal(h.el('crystal-pip-lock').hidden,!reference);
    const accessible=h.el('crystal-pip-open').getAttribute('aria-label');assert(accessible.includes(crystal));assert(accessible.includes(label));
    assert.equal(accessible.includes('已锁定'),Boolean(reference));assert.equal(JSON.stringify(scene),saved);
  }
  assert.deepEqual(h.scientificCalls,['label','label','label']);h.assertUnchanged();
});

test('only an actual outside tap closes the modal, never an inside tap or canceled pointer',()=>{
  const h=fixture({mobile:true}),dialog=h.el('crystal-dialog'),inside={clientX:120,clientY:100},outside={clientX:40,clientY:30};
  h.click('crystal-pip-open');
  for(const [start,end] of [[inside,inside],[inside,outside],[outside,inside]]){
    dialog.dispatch('pointerdown',start);dialog.dispatch('click',end);h.flush();assert.equal(dialog.open,true);
  }
  dialog.dispatch('pointerdown',outside);dialog.dispatch('pointercancel');dialog.dispatch('click',outside);h.flush();assert.equal(dialog.open,true);
  dialog.dispatch('pointerdown',outside);dialog.dispatch('click',outside);h.flush();
  assert.equal(dialog.open,false);assert.equal(h.presentation.compact,true);h.assertUnchanged();
});

test('a backdrop drag remains open even when its final click returns to the starting point',()=>{
  const h=fixture({mobile:true}),dialog=h.el('crystal-dialog'),outside={clientX:40,clientY:30};
  h.click('crystal-pip-open');
  dialog.dispatch('pointerdown',outside);dialog.dispatch('pointermove',{clientX:40,clientY:50});
  dialog.dispatch('click',outside);h.flush();assert.equal(dialog.open,true);
  // Also guard a displaced final click if no intermediate pointermove arrived.
  dialog.dispatch('pointerdown',outside);dialog.dispatch('click',{clientX:40,clientY:50});h.flush();assert.equal(dialog.open,true);
  dialog.dispatch('pointerdown',outside);dialog.dispatch('click',outside);h.flush();
  assert.equal(dialog.open,false);assert.equal(h.presentation.compact,true);h.assertUnchanged();
});

test('a queued native close guards rapid reopen and docks exactly once after a desktop breakpoint',()=>{
  const h=fixture({mobile:true}),dialog=h.el('crystal-dialog'),card=h.el('structure-card');
  h.click('crystal-pip-open');const before=h.redraws.length;
  const resizeWithoutCloseEvent=matches=>{
    h.media.matches=matches;for(const handler of h.media.listeners)handler({matches});
  };
  resizeWithoutCloseEvent(false);
  assert.equal(dialog.open,false);assert.equal(card.parentElement,h.el('crystal-dialog-slot'));
  assert.equal(h.redraws.length,before,'native close must finish through its queued event');
  assert.equal(h.el('crystal-pip-open').getAttribute('aria-expanded'),'true');
  h.el('crystal-pip-open').dispatch('click');assert.equal(dialog.modalCount,1);
  // Return briefly to mobile before close is delivered: mobile alone must not
  // permit another modal to open while the existing card is still finishing.
  resizeWithoutCloseEvent(true);h.el('crystal-pip-open').dispatch('click');
  assert.equal(dialog.modalCount,1);assert.equal(card.parentElement,h.el('crystal-dialog-slot'));
  assert.equal(h.redraws.length,before);resizeWithoutCloseEvent(false);
  h.flush();assert.equal(card.parentElement,h.el('structure-card-home'));
  assert.equal(h.redraws.length,before+1,'the original close event must dock once');
  assert.equal(h.el('crystal-pip-open').getAttribute('aria-expanded'),'false');assert.equal(h.el('crystal-pip').hidden,true);
  h.resize(true);h.click('crystal-pip-open');assert.equal(dialog.modalCount,2);assert.equal(dialog.open,true);
  assert.equal(card.parentElement,h.el('crystal-dialog-slot'));h.click('crystal-dialog-close');
  assert.equal(h.presentation.compact,true);h.assertUnchanged();
});

test('legacy MediaQueryList listener still moves the original card when the viewport changes',()=>{
  const h=fixture({legacyMedia:true});h.resize(true);assert.equal(h.presentation.compact,true);
  h.resize(false);assert.equal(h.presentation.compact,false);assert.equal(h.el('structure-card').parentElement,h.el('structure-card-home'));
  h.assertUnchanged();
});

test('unsupported dialog or media APIs keep the normal working card without any mutation',()=>{
  for(const options of [{dialogSupported:false},{mediaSupported:false}]){
    const h=fixture({mobile:true,...options});assert.equal(h.presentation,null);
    assert.equal(h.el('structure-card').parentElement,h.el('structure-card-home'));assert.equal(h.el('crystal-pip').hidden,true);
    assert.equal(h.el('body').classList.contains('pip-mobile'),false);assert.equal(h.redraws.length,0);assert.equal(h.scientificCalls.length,0);h.assertUnchanged();
  }
});

test('both production entry pages load one shared Canvas with the adapter before its renderer, and lite is synchronized',()=>{
  for(const file of ['index-drawings.html','index-lite.html']){
    const html=fs.readFileSync(path.join(root,file),'utf8');
    const scripts=[...html.matchAll(/<script\s+src="([^"?]+)(?:\?[^\"]*)?"/g)].map(match=>match[1]);
    const adapter=file==='index-lite.html'?'viewer-lite.js':'viewer-drawings.js';
    const order=['science/core.js','science/crystal-structure.js','science/atlas.js','science/spatial.js','crystal-pip.js','crystal-view.js',
                 'texture-loader-lite.js',adapter,'viewer-shared.js'];
    assert.deepEqual(scripts.filter(file=>order.includes(file)),order,file);
    assert(!scripts.some(name=>['viewer.js','model-data.js','science/routes.cjs'].includes(name)),file);
    assert.equal(scripts.filter(name=>['viewer-lite.js','viewer-drawings.js'].includes(name)).length,1);
    for(const src of scripts)assert(fs.existsSync(path.join(root,src)),src);
    const ids=[...html.matchAll(/\bid="([^\"]+)"/g)].map(match=>match[1]);
    assert.equal(ids.length,new Set(ids).size,'duplicate DOM IDs in '+file);
    assert.equal([...html.matchAll(/<canvas\b[^>]*\bid="crystal-view"/g)].length,1,file);
    assert.equal([...html.matchAll(/\bid="structure-card"/g)].length,1,file);
    for(const id of ['crystal-pip','crystal-pip-slot','crystal-pip-open','crystal-dialog','crystal-dialog-slot','crystal-dialog-close'])assert(ids.includes(id),file+' '+id);
  }
  const generated = new Map();
  vm.runInNewContext(fs.readFileSync(path.join(root,'scripts/sync-lite-page.cjs'),'utf8'),{
    __dirname:path.join(root,'scripts'),console:{log(){}},require(name){
      if(name==='node:path')return path;
      if(name==='node:fs')return {readFileSync:fs.readFileSync,writeFileSync(file,html){generated.set(file,html);}};
      throw new Error('Unexpected sync dependency '+name);
    }
  },{filename:'sync-lite-page.cjs'});
  assert.equal(generated.size,3);
  for(const name of ['index.html','index-lite.html','index-guide.html']){
    const file=path.join(root,name);
    assert.equal(generated.get(file),fs.readFileSync(file,'utf8'));
  }
  assert.equal(generated.get(path.join(root,'index.html')), generated.get(path.join(root,'index-lite.html')));
  const lesson=generated.get(path.join(root,'index-guide.html'));
  assert.doesNotMatch(lesson,/goatcounter|usage-stats|zgo\.at|kikuchiPendingScan/);
  assert.match(lesson,/class="teaching-app lite-app lesson"/);
});
