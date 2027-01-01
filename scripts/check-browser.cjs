// Optional, real-browser check. Serve the repository locally and pass the base URL.
// No test JavaScript is included in the live app. No external analytics during QA.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = new URL(process.argv[2] || 'http://127.0.0.1:8765/');
const dst = process.env.KIKUCHI_SCREENSHOTS;
const frame = page => page.evaluate(() => new Promise(resolve => {
  let n=5;
  function loop() {if(--n) requestAnimationFrame(loop);else resolve();}
  requestAnimationFrame(loop);
}));
const el = (page,id) => page.locator('#'+id);
async function ready(page) {
  await page.waitForFunction(() => document.getElementById('loading')?.hidden &&
    (!document.getElementById('detail-status') ||
     document.getElementById('detail-status').textContent==='高清细节已载入'), null, {timeout:30000});
  await frame(page);
}
async function shot(page,name) {
  if(!dst)return;
  fs.mkdirSync(dst,{recursive:true});
  await page.screenshot({path:path.join(dst,name+'.png')});
}
async function share(page) {
  await el(page,'share').evaluate(b=>b.click());
  const s=await page.evaluate(()=>window.shared);
  assert(s);
  return new URL(s);
}
async function go(page,where) {
  await page.goto(new URL(where,base).href, {waitUntil:'domcontentloaded'});
  await ready(page);
}
function nearQuaternion(a,b) {
  const values = s=>s.split(',').map(Number);
  const x=values(a),y=values(b);
  assert.equal(x.length,4);assert.equal(y.length,4);
  assert(Math.min(...[1,-1].map(s=>Math.hypot(...x.map((v,i)=>v-s*y[i]))))<3e-6,a+' vs '+b);
}
const button=(p,id)=>p.locator('[data-model="'+id+'"]');
const preset=(p,id)=>p.locator('[data-view="'+id+'"]');
async function change(p,id) {
  await button(p,id).click();await ready(p);
  assert.equal(await button(p,id).getAttribute('aria-pressed'),'true');
  assert.match(await el(p,'model-tag').textContent(),new RegExp('^'+id));
}
async function compact(p) {return el(p,'crystal-pip-open').isVisible();}
async function expand(p) {
  if(await compact(p))await el(p,'crystal-pip-open').click();
  await frame(p);
}
async function fold(p) {
  if(await el(p,'crystal-dialog-close').isVisible())await el(p,'crystal-dialog-close').click();
  await frame(p);
}
async function manualGuide(page,label) {
  const mainState=()=>page.evaluate(()=>['viewer','crystal-view'].map(id=>document.getElementById(id).toDataURL()));
  const before=await mainState(), params=(await share(page)).search;
  await el(page,'guide-open').click();
  const iframe=el(page,'guide-player').locator('iframe');
  await iframe.waitFor();
  const lesson=await (await iframe.elementHandle()).contentFrame();
  await lesson.waitForFunction(()=>window.KikuchiLessonModel?.ready);
  await frame(lesson);
  assert.equal(await el(lesson,'lesson-play-label').textContent(),'播放');
  assert.equal(await lesson.locator('script[src*="goat"],script[src*="usage-stats"],script[src*="zgo.at"]').count(),0);
  const check=async (chapter,step)=>{
    await frame(lesson);
    const s=await lesson.evaluate(()=>{
      const ui=document.querySelector('#lesson-screen'), rect=el=>el.getBoundingClientRect();
      const clipped=[...ui.querySelectorAll('button,h1,#lesson-caption,canvas')].filter(el=>{
        const {height,width,x,y}=rect(el);
        return height && width && (x<-1||y<-1||x+width>innerWidth+1||y+height>innerHeight+1);
      }).map(b=>b.id||b.textContent);
      return [ui.dataset.chapter,ui.dataset.step,document.querySelector('#lesson-error').hidden,clipped,
        ui.scrollWidth<=innerWidth+1,ui.scrollHeight<=innerHeight+1];
    });
    assert.deepEqual(s,[String(chapter),String(step),true,[],true,true],label+' '+JSON.stringify(s));
  };
  const tab=async n=>{await lesson.locator('#lesson-chapters button').nth(n-1).click();await check(n,1);};
  const next=async (ch,n)=>{await el(lesson,'lesson-next').click();await check(ch,n);};
  await check(1,1);
  await next(1,2);
  assert.equal(await el(lesson,'band-picker').inputValue(),'FCC:1,1,0');
  await next(1,3);
  assert.match(await el(lesson,'band-explain').textContent(),/斜对/);
  await shot(page,'guide-plane-'+label);
  await tab(2);
  await next(2,2);await next(2,3);await next(2,4);
  assert.equal(await el(lesson,'structure-lock').getAttribute('aria-pressed'),'true');
  assert.match(await el(lesson,'structure-reference').textContent(),/111/);
  await tab(3);await next(3,2);
  const pixel=()=>el(lesson,'crystal-view').evaluate(c=>c.toDataURL());
  const column=await pixel();
  await next(3,2);
  assert.equal(await el(lesson,'lesson-next').textContent(),'松开');
  assert.equal(await el(lesson,'peek').getAttribute('aria-pressed'),'true');
  assert.notEqual((await pixel())===column,true);
  await shot(page,'guide-atoms-'+label);
  await next(3,3);
  assert.equal(await el(lesson,'peek').getAttribute('aria-pressed'),'false');
  assert((await pixel())===column,'Release restored the exact atom image');
  await tab(4);
  await next(4,2);await next(4,3);
  assert.equal(await el(lesson,'lesson-axis').innerText(),'[110]');
  await next(4,4);
  assert.equal(await el(lesson,'lesson-axis').innerText(),'[0001]');
  await shot(page,'guide-align-'+label);
  await next(4,5);await next(4,6);
  assert.equal(await el(lesson,'lesson-model').textContent(),'FCC');
  assert.equal(await el(lesson,'lesson-axis').textContent(),'自由取向');
  await tab(5);await next(5,2);await next(5,3);await next(5,4);
  assert.match(await el(lesson,'layer-result').textContent(),/C 位.*A 位/);
  await shot(page,'guide-layers-'+label);
  await el(lesson,'lesson-replay').click();await check(5,1);
  await el(lesson,'lesson-play').click();await frame(lesson);
  assert.equal(await el(lesson,'lesson-play-label').textContent(),'暂停');
  await el(lesson,'lesson-play').click();
  await page.keyboard.press('Escape');
  await iframe.waitFor({state:'detached'});
  await frame(page);
  assert.equal((await share(page)).search,params);
  assert(before.every((s,i)=>s.length>500));
  assert(JSON.stringify(before)===JSON.stringify(await mainState()),'Guide must not alter either main image');
  console.log('PASS',label,'five step-by-step lessons, real tilt/release, fit, replay, Escape and unchanged visitor state');
}
async function linked(page,label) {
  await go(page,'');
  assert.equal(await button(page,'FCC').getAttribute('aria-pressed'),'true');
  assert(!await page.locator('#guide-player iframe').count());
  await shot(page,'first-'+label);
  await preset(page,'111').click();await ready(page);
  await el(page,'link-views').click();await frame(page);
  assert(await el(page,'link-tools').isVisible());
  await expand(page);
  assert.equal(await el(page,'structure-info').getAttribute('open'),null);
  await el(page,'structure-lock').click();await fold(page);
  const orig=(await share(page)).searchParams;
  assert.equal(orig.get('svref'),'1,1,1');
  for(const [id,d] of [['BCC','110'],['HCP','0001'],['FCC','111']]) {
    await change(page,id);
    assert.equal(await el(page,'pair-'+id).textContent(),'['+d+']');
    assert((await el(page,'structure-reference').textContent()).includes('['+d+']'));
    const params=(await share(page)).searchParams;
    assert.equal(params.get('svref'),[...d].join());
    assert.equal(params.get('align'),'1');
    assert.equal(params.get('refFrom'),'FCC:1,1,1');
    if(id==='HCP')await shot(page,'linked-'+label);
    if(id==='FCC')nearQuaternion(orig.get('q'),params.get('q'));
  }
  await el(page,'zoom-in').click();
  await el(page,'viewer').press('ArrowDown');await page.waitForTimeout(335);
  await ready(page);
  const q=(await share(page)).searchParams.get('q');
  for(const id of ['HCP','BCC','FCC']) await change(page,id);
  const saved=await share(page);
  assert.equal(saved.searchParams.get('zoom'),'115');
  nearQuaternion(saved.searchParams.get('q'),q);
  await go(page,saved);
  nearQuaternion((await share(page)).searchParams.get('q'),q);
  await el(page,'link-normal').click();await ready(page);
  await expand(page);await el(page,'layer-3').click();await frame(page);
  await shot(page,'layer-'+label);
  await fold(page);
  await change(page,'BCC');
  assert(await el(page,'layer-reading').isHidden());
  await change(page,'HCP');
  assert.equal(await el(page,'layer-3').getAttribute('aria-pressed'),'true');
  await expand(page);await el(page,'layer-0').click();await fold(page);
  await el(page,'band-picker').selectOption('HCP:0,0,0,1');await frame(page);
  assert.match(await el(page,'structure-plane').textContent(),/0002.*0001.*消光/);
  await change(page,'BCC');
  assert.equal(await el(page,'band-picker').inputValue(),'BCC:1,1,0');
  await change(page,'FCC');
  assert.equal(await el(page,'band-picker').inputValue(),'FCC:1,1,1');
  const current=await share(page);
  await go(page,current);
  assert.equal(await el(page,'band-picker').inputValue(),'FCC:1,1,1');
  console.log('PASS',label,'signed directions and references, roll, zoom, links, layers and reflections across three crystals');
}
async function liveTaps(page,label) {
  // At identity x+y=0 on the cubic (001) facet. Positive y points down
  // in screen pixels, so equal positive offsets land on this centreline.
  for(const crystal of ['FCC','BCC','HCP']) {
    await go(page,'?crystal='+crystal+'&q=0,0,0,1');
    const r=await el(page,'viewer').boundingBox();
    const inset=await el(page,'viewer').evaluate(c=>parseFloat(getComputedStyle(c).getPropertyValue('--view-inset')||'110'));
    const radius=Math.min(r.width*(inset<50?.48:.41),Math.max(r.height*.45,r.height-inset)*.47);
    const x=r.x+r.width/2,y=r.y+r.height/2;
    const touch=await page.evaluate(()=>navigator.maxTouchPoints>0);
    const click=(x,y)=>touch?page.touchscreen.tap(x,y):page.mouse.click(x,y);
    await click(x,y);
    assert.equal(await el(page,'band-picker').inputValue(),'');
    const hexa=crystal==='HCP';
    await click(x+radius*(hexa ? .28 : .16),y+radius*(hexa ? 0 : .16));
    const key=crystal+(hexa?':0,1,-1,0':':1,1,0');
    assert.equal(await el(page,'band-picker').inputValue(),key);
    await page.mouse.move(x,y);await page.mouse.down();
    await page.mouse.move(x,y-radius*.56,{steps:10});await page.mouse.up();
    await page.waitForTimeout(300);await ready(page);
    assert.match(await el(page,'band-explain').textContent(),/斜对/);
    await shot(page,'selected-'+crystal+'-'+label);
    await expand(page);
    assert(await el(page,'band-reading').isVisible());
    await el(page,'band-exit').click();await fold(page);
    assert.equal(await el(page,'band-picker').inputValue(),'');
  }
  console.log('PASS',label,'actual canvas taps, label exclusion, drag, oblique section, exit');
}
async function catalogue(page) {
  for(const [id,count] of [['FCC',37],['BCC',73],['HCP',25]]) {
    await go(page,'?crystal='+id);
    const picker=el(page,'band-picker');
    const ids=await picker.evaluate(b=>Array.from(b.options,o=>o.value).filter(Boolean));
    assert.equal(ids.length,count);assert.equal(new Set(ids).size,count);
    const checked=await page.evaluate(async list=>{
      const $=id=>document.getElementById(id);
      const picker=$('band-picker');
      const next=()=>new Promise(r=>requestAnimationFrame(r));
      for (const id of list) {
        picker.value=id;
        picker.dispatchEvent(new Event('change',{bubbles:true}));
        await next();await next();
        const label='('+id.split(':')[1].split(',').map(d=>Number(d)<0?d.slice(1)+'\u0305':d).join('')+')';
        if ($('band-reading').hidden||!$('band-plane').textContent.includes(label)||
            !$('crystal-view').getAttribute('aria-label').includes(label)||
            !$('structure-plane').textContent.includes('允许代表反射'))return {id,label};
      }
      return true;
    },ids);
    assert.equal(checked,true,JSON.stringify(checked));
    await el(page,'band-clear').click();await frame(page);
    assert(await el(page,'band-reading').isHidden());
    console.log('PASS',id,count,'unique lines linked to geometric sections and reflection readouts');
  }
}
async function legacy(page,label) {
  await go(page,'index-original.html?crystal=BCC&edition=day&q=0,0,0,1&face=17&zoom=125#guide');
  assert(page.url().includes('index-lite.html?'));
  assert.equal(await el(page,'guide').getAttribute('open'),'');
  assert.equal((await share(page)).searchParams.get('edition'),'teaching');
  await page.locator('#guide summary').click();
  await el(page,'notes-link').click();
  assert.equal(await el(page,'guide').getAttribute('open'),'');
  await page.locator('.edition-settings summary').click();
  await page.locator('[data-edition=day]').click();await ready(page);
  assert(await el(page,'band-tools').isHidden());
  assert.equal((await share(page)).searchParams.get('zoom'),'125');
  await el(page,'link-views').click();
  await change(page,'HCP');
  assert.equal((await share(page)).searchParams.get('cubic'),'day');
  await change(page,'FCC');
  assert.equal((await share(page)).searchParams.get('edition'),'day');
  await el(page,'band-teaching').click();await ready(page);
  await el(page,'link-normal').click();await ready(page);
  const a=await share(page);
  await el(page,'render-mode-link').click();
  await page.waitForURL(/index-drawings\.html/);await ready(page);
  const b=await share(page);
  assert.equal(b.searchParams.get('align'),'1');
  nearQuaternion(a.searchParams.get('q'),b.searchParams.get('q'));
  await change(page,'HCP');
  assert.equal(await el(page,'pair-HCP').textContent(),'[0001]');
  await el(page,'render-mode-link').click();
  await page.waitForURL(/index-lite\.html/);await ready(page);
  assert.equal(await el(page,'pair-HCP').textContent(),'[0001]');
  console.log('PASS',label,'historic links, folded notes, genuine Day, Lite ↔ Full');
}
(async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.BROWSER_CHANNEL?{channel:process.env.BROWSER_CHANNEL}:{})});
  const errors=[];
  console.log('Chromium',browser.version(),base.href);
  try{
    for (const [w,h] of [[390,844],[1280,720],[320,568],[844,390],[568,320],[768,1024],[1024,768],[640,560],[720,540]]) {
      if(process.argv.length>3&&!process.argv.slice(3).includes(String(w)))continue;
      const label=w+'x'+h;
      const touch=w<1000;
      const ctx=await browser.newContext({viewport:{width:w,height:h},isMobile:touch,hasTouch:touch,deviceScaleFactor:touch?2:1,locale:'zh-CN',reducedMotion:'reduce'});
      const page=await ctx.newPage();
      page.setDefaultTimeout(16000);
      const cdp=await ctx.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.setBlockedURLs',{urls:['*goatcounter*','*zgo.at*']});
      page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
      page.on('response',resp=>{if(resp.status()>=400&&resp.url().startsWith(base.href))errors.push(resp.status()+' '+resp.url());});
      await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.shared=text;}}}));
      if([390,1280,844].includes(w)){
        await linked(page,label);
        await liveTaps(page,label);
      }
      if([390,1280].includes(w))await legacy(page,label);
      if(w===1280)await catalogue(page);
      await go(page,'?crystal=HCP&align=1&band=HCP:0,1,-1,0&q=-0.275637,0,0,0.961262&face=0');
      await manualGuide(page,label);
      assert.deepEqual(errors,[]);
      await ctx.close();
    }
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
