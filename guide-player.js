/* This file only runs in index-guide.html. Move the actual viewer and a few
 * existing buttons into a small stage. Never draw illustrative crystal art. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const viewer = $('viewer'), lattice = $('crystal-view'), hand = $('guide-hand');
  const scene = window.KikuchiLessonModel, S = window.KikuchiStructure;
  if (self !== top) $('lesson-home').hidden = true;
  if (!scene || !S) { $('lesson-error').hidden = false; return; }
  $('lesson-map').append(viewer);
  $('lesson-projection').append(lattice);
  const model = id => document.querySelector('[data-model="' + id + '"]');
  const view = id => document.querySelector('[data-view="' + id + '"]');
  const models = ['FCC','BCC','HCP'].map(model);
  const pause = $('lesson-play'), next = $('lesson-next'), nextLabel = next.querySelector('span');
  const dock = $('lesson-action-buttons'), parked = document.querySelector('main');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const corner = (node,x,y) => () => {
    const r = node.getBoundingClientRect();
    return [r.left + x*r.width,r.top + y*r.height];
  };
  const tip = (node,get) => () => {
    const p = get();
    if (!p) return null;
    const r = node.getBoundingClientRect();
    return [r.left+p[0],r.top+p[1]];
  };
  const tap = (caption,target,options={}) =>
    ({caption,target,point:corner(target,.5,.5),duration:2100,...options});
  const drag = caption => ({
    caption,target:viewer,point:corner(viewer,.34,.45),end:corner(viewer,.68,.59),
    type:'drag',duration:3500
  });
  const result = caption => ({caption,duration:2000});
  const chapters = [
    { short:'点线', title:'一条线，在哪个面上？', action:'沿晶向观察',
      buttons:[view('001'),view('110'),view('111')],
      steps:[
        tap('点球上的一条线，看旁边的晶格。',viewer,
          {type:'line',point:tip(viewer,scene.linePoint),after:()=>scene.band?.id==='FCC:1,1,0'}),
        drag('拖动球，看这条线展开成同色的面。'),
        result('斜着看，就能看清这张面。')
      ] },
    { short:'锁晶向', title:'转动时，记住原来的方向', action:'沿晶向观察',
      buttons:[view('001'),view('111'),$('structure-lock')],
      steps:[
        tap('先选 [111]，正对这个方向看。',view('111')),
        tap('点「锁定」，留住这根参考箭头。',$('structure-lock')),
        drag('转动球，蓝箭头跟着晶体一起转。'),
        result('箭头指向原来的 [111]，淡蓝色是锁定面。')
      ] },
    { short:'看原子', title:'一个点里，藏着几个原子？', action:'查看原子列',
      buttons:[$('peek')],
      steps:[
        tap('点晶格中心的蓝灰圆点。',lattice,{type:'column',point:tip(lattice,scene.columnPoint),
          after:()=>!$('peek-tools').hidden}),
        tap('按住「轻倾」，看金圈慢慢分开。',$('peek'),{type:'hold',duration:3700}),
        result('松开后，同一列原子又叠到了一起。')
      ] },
    { short:'对照', title:'换一种晶体，保持同一方位', action:'晶体结构',
      buttons:[$('link-views'),...models],
      prepare:()=>view('111').click(),
      steps:[
        tap('从 FCC [111] 开始，点「锁定对照」。',$('link-views')),
        tap('切到 BCC，对应的是 [110]。',model('BCC')),
        tap('再看 HCP，对应的是 [0001]。',model('HCP')),
        drag('试着转个角度。'),
        tap('切回 FCC，刚才的角度也会保留。',model('FCC')),
        result('可以来回切换，也可以点「解除对照」。')
      ] },
    { short:'看分层', title:'第三层，会回到原位吗？', action:'FCC 与 HCP',
      buttons:[0,1,2,3].map(i=>$('layer-'+i)),
      prepare:()=>{view('111').click();$('link-views').click();},
      steps:[
        tap('正看密排层，记住第一层的蓝圈。',$('layer-1')),
        tap('第二层都落在第一层的空隙里。',$('layer-2')),
        tap('再点第三层，比较实心点和蓝圈。',$('layer-3')),
        result('HCP 回到 A 位，FCC 落在新的 C 位。')
      ] }
  ];
  let chapter=0, step=0, elapsed=0, last=null, raf=0, loadStart=0;
  let playing=false, ended=false, pressed=false, done=false, initial=null, lastTip=null, waitFrames=0;
  let heldFrame=false;
  const tabs = chapters.map(({short},index) => {
    const button=document.createElement('button');
    button.type='button';
    button.textContent=short;
    button.setAttribute('aria-label','第 '+(index+1)+' 节，'+chapters[index].title);
    button.addEventListener('click',()=>start(index,playing||ended&&!reduced.matches));
    $('lesson-chapters').append(button);
    return button;
  });
  const allButtons = [...new Set(chapters.flatMap(x=>x.buttons))];
  function send(node,type,point) {
    const init = {pointerId:1,pointerType:'mouse',button:0,buttons:type==='pointerup'?0:1,
      clientX:point[0],clientY:point[1],bubbles:true,cancelable:true};
    node.dispatchEvent(type==='click' ? new MouseEvent(type,init) : new PointerEvent(type,init));
  }
  function showTip(p,down=false) {
    lastTip=p;
    hand.hidden=false;
    hand.style.transform='translate3d('+p[0]+'px,'+p[1]+'px,0)';
    hand.classList.toggle('pressing',down);
    hand.classList.toggle('flip',p[0]>innerWidth-68);
  }
  const hint=document.createElement('span');
  hint.id='lesson-empty';
  hint.textContent='点选重叠的原子';
  function setText(node,value) {
    if (node.textContent!==value) node.textContent=value;
  }
  function updateReadings() {
    setText($('lesson-model'),scene.crystal);
    const layer = !$('layer-reading').hidden;
    setText($('lesson-grid-title'),layer?'密排层':'晶格');
    setText($('lesson-axis'),scene.direction?S.label(scene.direction):'自由取向');
    const plane=$('lesson-plane');
    setText(plane,layer?'FCC / HCP':scene.band?S.label(scene.band.indices,true):
      chapter===1&&$('structure-lock').getAttribute('aria-pressed')==='true'?'锁定 [111]':
      chapter===2&&!$('structure-depth').hidden?$('structure-depth-title').textContent.split(' · ')[0]:'');
    plane.style.color=scene.band?.color||'';
    const empty=chapter===2&&$('peek-tools').hidden;
    if (empty&&!hint.isConnected) dock.append(hint);
    if (!empty&&hint.isConnected) hint.remove();
    $('peek').hidden=empty;
    $('lesson-media').classList.toggle('layers',layer);
  }
  function play(value) {
    playing=value;
    if (playing && heldFrame) {
      heldFrame=false;
      nextLabel.textContent='下一步';
    }
    last=null;
    scene.pause(!value);
    $('lesson-symbol').setAttribute('d',value?'M8 5v14M16 5v14':'M7 4 19 12 7 20Z');
    $('lesson-play-label').textContent=value?'暂停':ended?'再看一次':'播放';
    document.body.classList.toggle('paused',!value);
    if(value)schedule();
  }
  function schedule(){if(!raf&&!document.hidden)raf=requestAnimationFrame(tick);}
  function setStep(index) {
    step=index; elapsed=0; last=null; done=pressed=heldFrame=false;
    loadStart=0; waitFrames=2;
    const lesson=chapters[chapter], current=lesson.steps[step];
    $('lesson-screen').dataset.step=String(index+1);
    $('lesson-caption').textContent=current.caption;
    hand.classList.remove('pressing');
    hand.hidden=!current.target;
    initial=lastTip || corner(viewer,.62,.72)();
    if(current.target)showTip(initial);
    nextLabel.textContent=index===lesson.steps.length-1 ? (chapter===chapters.length-1?'完成':'下一节') : '下一步';
    schedule();
  }
  function start(index,autoplay=true) {
    chapter=index;ended=false;lastTip=null;
    $('lesson-error').hidden=true;
    const lesson=chapters[index];
    $('lesson-screen').dataset.chapter=String(index+1);
    $('lesson-number').textContent='0'+(index+1)+' / 0'+chapters.length;
    $('lesson-topic').textContent=lesson.title;
    $('lesson-action-name').textContent=lesson.action;
    tabs.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));
    allButtons.forEach(b=>parked.append(b));
    dock.replaceChildren(...lesson.buttons);
    scene.reset();
    lesson.prepare?.();
    setStep(0);
    play(autoplay);
  }
  function act(current,point,amount) {
    if (!pressed) {
      pressed=true;
      if (current.type==='line'||current.type==='drag'||current.type==='hold')
        send(current.target,'pointerdown',current.type==='drag'?current.point():point);
      else if(current.type==='column') send(lattice,'click',point);
      else current.target.click();
      if(current.type==='line')send(viewer,'pointerup',point);
      if(current.after && !current.after())return fail();
    }
    if (current.type==='drag')send(viewer,'pointermove',point);
    if (amount>=1&&!done) {
      done=true;
      if(current.type==='drag'||current.type==='hold')send(current.target,'pointerup',point);
      hand.classList.remove('pressing');
    }
  }
  function fail() {
    $('lesson-error').hidden=false;hand.hidden=true;
    play(false);
  }
  function advance() {
    if (step+1<chapters[chapter].steps.length) setStep(step+1);
    else if (chapter+1<chapters.length) start(chapter+1,playing);
    else {
      ended=true;play(false);
      hand.hidden=true;nextLabel.textContent='返回模型';
      $('lesson-progress').firstElementChild.style.width='100%';
    }
  }
  const ease=t=>t*t*(3-2*t);
  const clamp=t=>Math.max(0,Math.min(1,t));
  const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*ease(clamp(t)));
  function tick(now) {
    raf=0;
    if(document.hidden)return;
    const lesson=chapters[chapter], current=lesson.steps[step];
    if(waitFrames>0) {waitFrames--;schedule();return;}
    if(!scene.ready){
      last=null;
      if(!loadStart)loadStart=now;
      if(now-loadStart>15000)return fail();
      schedule();return;
    }
    loadStart=0;
    updateReadings();
    const dt=last===null?0:Math.min(80,now-last);
    last=now;
    if(playing)elapsed+=dt;
    const ratio=clamp(elapsed/current.duration);
    const progress=$('lesson-progress').firstElementChild;
    progress.style.width=((step+ratio)/lesson.steps.length*100)+'%';
    if(current.target){
      const target=current.point();
      if(!target&&!pressed)return fail();
      const p=target||lastTip;
      const begin=current.type==='drag' ? .23 : .36;
      const end=current.type==='drag' ? .78 : current.type==='hold' ? .74 : .46;
      const t=clamp((ratio-begin)/(end-begin));
      const position=ratio<begin&&playing&&!reduced.matches?mix(initial,p,ratio/begin):
        current.end?mix(p,current.end(),reduced.matches&&t>0?1:t):p;
      showTip(position,ratio>=begin&&ratio<end);
      if(ratio>=begin&&!done){
        act(current,position,t);
        if(!$('lesson-error').hidden)return;
      }
      if(ratio>end+.1)hand.hidden=true;
    }
    if (!playing)return;
    if(ratio>=1)advance();
    if(playing)schedule();
  }
  function close() {
    if(self!==top)parent.postMessage('kikuchi:close','*');
    else location.href='index.html';
  }
  $('lesson-replay').addEventListener('click',()=>start(chapter,!reduced.matches||playing));
  pause.addEventListener('click',()=>{
    if (!$('lesson-error').hidden)return start(chapter);
    if (ended)return start(0);
    play(!playing);
  });
  next.addEventListener('click',()=>{
    if(ended)return close();
    if(!$('lesson-error').hidden)return start((chapter+1)%chapters.length,playing);
    // Finish the action through the same controls even when skipping a tween.
    if(!scene.ready||waitFrames>0)return;
    const current=chapters[chapter].steps[step];
    if(current.target&&!done){
      const point=current.point()||lastTip;
      if(!point)return fail();
      if(!pressed)act(current,point,0);
      if(!$('lesson-error').hidden)return;
      // In step mode the two ends of the tilt need separate still frames.
      // Use exactly the same computed pose as a real press on the model.
      if(!playing&&current.type==='hold'&&!heldFrame){
        scene.finishTilt(true);
        heldFrame=true;
        elapsed=current.duration*.6;
        nextLabel.textContent='松开';
        schedule();
        return;
      }
      if(!done)act(current,current.end?.()||point,1);
    }
    if(current.type==='hold')scene.finishTilt(false);
    if (chapter===chapters.length-1&&step===chapters[chapter].steps.length-1)return close();
    advance();
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();close();}
    if(e.key===' '&&e.target===document.body){e.preventDefault();pause.click();}
  });
  document.addEventListener('visibilitychange',()=>{
    last=null;loadStart=0;
    if(document.hidden){cancelAnimationFrame(raf);raf=0;}
    else {
      // The viewer cancels pointer capture when leaving the page. A
      // half-drag can't continue from those old screen coordinates.
      const current=chapters[chapter].steps[step];
      if (pressed&&!done&&['drag','hold'].includes(current.type)) start(chapter,playing);
      else schedule();
    }
  });
  window.addEventListener('resize',()=>{
    lastTip=null;last=null;
    const current=chapters[chapter].steps[step];
    if(pressed&&!done&&current.type==='drag')return start(chapter,playing);
    initial=current.point?.()||corner(viewer,.62,.72)();
    schedule();
  });
  start(0,!reduced.matches);
})();
