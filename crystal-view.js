/* Linked Canvas view. The main quaternion is the ONLY orientation source.
 * Local controls select a reference or lattice sites; they never rotate/move atoms. */
(function(){
  'use strict';
  const C=window.KikuchiCore,S=window.KikuchiStructure,T=window.KikuchiSpatial;
  function create(cancelPeek=()=>{},clearBand=()=>{},onLock=()=>{}){
    const $=id=>document.getElementById(id),canvas=$('crystal-view');
    if(!canvas||!canvas.getContext||!C||!S)return null;
    const ctx=canvas.getContext('2d');if(!ctx)return null;
    const geometries=new Map(),depthRows=new Map();
    let current=null,lastState=null,lastKey='',renderCount=0,metricKey='',restorePending=true;
    let reference=null,columnSelection=null,activeAtomId=null,hitColumns=[],columnOptionsKey='',pointer=null,suppressClick=false;
    const set=(id,text)=>{if($(id).textContent!==text)$(id).textContent=text;};
    const number=i=>i<20?String.fromCodePoint(0x2460+i):String(i+1);
    const redraw=()=>{lastKey='';if(lastState)update(lastState);};
    const presentation=window.CrystalPiP&&!document.body.classList.contains('lesson')?window.CrystalPiP.create(()=>{cancelPeek();redraw();}):null;
    let previewReference=null,layer=0,parkedLayer=0;
    const layerButtons=[0,1,2,3].map(i=>$('layer-'+i));
    layerButtons.forEach((button,i)=>button.addEventListener('click',()=>{
      if(!current?.comparison?.active||lastState.previewing)return;
      if(i)clearBand();
      layer=i;redraw();
    }));
    function peekPose(){
      if(!current||!T||presentation?.compact||layer)return null;
      const {width,height}=canvas.getBoundingClientRect(),size=Math.min(width,height);
      const pose=T.peekPose(current,columnSelection,size*.39/current.geometry.extent,atomRadius(size));
      if(pose)previewReference=S.captureReference(current);
      return pose;
    }
    const atomRadius=size=>Math.max(4.5,Math.min(7,size/36));
    // Docking changes this Canvas size even when the main camera is idle.
    if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>{if(lastState)update(lastState);}).observe(canvas);
    function clearColumn(){columnSelection=null;activeAtomId=null;}
    function chooseColumn(index){
      if(!current||lastState.previewing||layer||!current.columns[index])return;
      columnSelection=S.captureColumn(current,current.columns[index]);
      activeAtomId=columnSelection.ids[0];redraw();
    }
    function referenceFor(s,indices){
      if(!indices)return null;
      const axis=C.unit(C.direction(s.crystal,indices,s.ca)),plane=S.highlightPlane(s.geometry,axis);
      return {crystal:s.crystal,ca:s.ca,indices:indices.slice(),axis,
        plane:plane?{indices:plane.indices.slice(),offset:plane.offset}:null};
    }
    function restore(state,s){
      const params=new URLSearchParams(window.location.search),value=params.get('svref');
      if(params.has('crystal')&&params.get('crystal')!==s.crystal)return;
      if(!state.band&&(s.comparison?.active||s.comparison?.parkLayers)&&/^[1-3]$/.test(params.get('layer')))
        layer=Number(params.get('layer'));
      // Only known, signed atlas directions can be restored as a reference.
      const indices=(state.referenceDirections||[]).find(d=>d.join(',')===value);
      if(indices)reference=referenceFor(s,indices);
      const raw=params.get('svatoms')||'',ids=raw.length<=2048?raw.split(','):[];
      if(ids.length&&ids.length<=s.atoms.length&&new Set(ids).size===ids.length){
        const candidate={crystal:s.crystal,ca:s.ca,ids};
        if(S.columnView(s,candidate)){
          columnSelection=candidate;
          activeAtomId=ids.includes(params.get('svfocus'))?params.get('svfocus'):ids[0];
        }
      }
    }
    function writeURL(url){
      url.searchParams.delete('layer');
      if(layer&&current?.comparison?.active)url.searchParams.set('layer',layer);
      if(parkedLayer&&current?.comparison?.parkLayers)url.searchParams.set('layer',parkedLayer);
      for(const name of ['svref','svatoms','svfocus'])url.searchParams.delete(name);
      if(reference)url.searchParams.set('svref',reference.indices.join(','));
      if(columnSelection){url.searchParams.set('svatoms',columnSelection.ids.join(','));url.searchParams.set('svfocus',activeAtomId);}
    }
    $('structure-lock').addEventListener('click',()=>{
      if(lastState?.previewing)return;
      if(reference)reference=null;else if(current)reference=S.captureReference(current);
      onLock(reference);
      redraw();
    });
    $('structure-column').addEventListener('change',event=>{
      const value=event.target.value;
      if(value===''){clearColumn();redraw();}
      else if(/^\d+$/.test(value))chooseColumn(Number(value));
    });
    $('structure-column-clear').addEventListener('click',()=>{clearColumn();redraw();});
    $('structure-column-next').addEventListener('click',()=>{
      if(!columnSelection)return;
      const ids=columnSelection.ids;activeAtomId=ids[(ids.indexOf(activeAtomId)+1)%ids.length];redraw();
    });
    // Allow vertical scrolling on phones. A drag/cancel never selects an atom.
    canvas.addEventListener('pointerdown',event=>{pointer={x:event.clientX,y:event.clientY};suppressClick=false;});
    canvas.addEventListener('pointermove',event=>{if(pointer&&Math.hypot(event.clientX-pointer.x,event.clientY-pointer.y)>8)suppressClick=true;});
    canvas.addEventListener('pointerup',event=>{if(pointer&&Math.hypot(event.clientX-pointer.x,event.clientY-pointer.y)>8)suppressClick=true;pointer=null;});
    canvas.addEventListener('pointercancel',()=>{pointer=null;suppressClick=true;});
    canvas.addEventListener('click',event=>{
      if(presentation&&presentation.compact)return;
      if(suppressClick){suppressClick=false;return;}
      const rect=canvas.getBoundingClientRect(),x=event.clientX-rect.left,y=event.clientY-rect.top;
      const hits=hitColumns.map(h=>({...h,distance:Math.hypot(h.x-x,h.y-y)})).filter(h=>h.distance<=14).sort((a,b)=>a.distance-b.distance);
      if(hits.length)chooseColumn(hits[0].index);
    });
    function updateControls(s,locked,tracked){
      const lock=$('structure-lock');lock.disabled=!reference&&!s.directionIndices;
      lock.setAttribute('aria-pressed',String(Boolean(reference)));
      set('structure-lock',reference?'解除锁定':s.directionIndices?'锁定 '+S.label(s.directionIndices):'先选择晶向');
      set('structure-lock-hint',reference?'转动球，箭头跟着转':s.directionIndices?'转动时保留箭头':'选晶向后可锁定');
      $('structure-reference').hidden=!locked;
      if(locked)set('structure-reference','参考 '+S.label(locked.indices)+' 已锁定 · 当前偏离 '+(locked.angle*180/Math.PI).toFixed(1)+'°');
      const entries=s.columns.map((column,index)=>({column,index,ids:column.atoms.map(a=>a.id).sort().join(',')}))
        .sort((a,b)=>b.column.atoms.length-a.column.atoms.length||a.ids.localeCompare(b.ids));
      // The depth order changes on rotation, even when membership stays fixed.
      const signature=entries.map(e=>e.ids).join('|');
      const selectedSignature=columnSelection?columnSelection.ids.slice().sort().join(','):'';
      const optionsKey=signature+'|'+selectedSignature;
      if(optionsKey!==columnOptionsKey){
        columnOptionsKey=optionsKey;
        const option=(value,text)=>{const el=document.createElement('option');el.value=value;el.textContent=text;return el;};
        const options=[option('','点圆点，或选一列')];
        if(columnSelection)options.push(option('tracked','继续追踪这 '+columnSelection.ids.length+' 个原子'));
        entries.forEach((e,i)=>options.push(option(String(e.index),'第 '+(i+1)+' 列 · '+e.column.atoms.length+' 个'+(e.column.atoms.length>1?'重合':'')+'原子')));
        $('structure-column').replaceChildren(...options);
      }else{
        const options=$('structure-column').children, start=columnSelection?2:1;
        entries.forEach((entry,i)=>{
          const current=options[start+i],value=String(entry.index);
          if(current.value!==value)current.value=value;
        });
      }
      const selectedEntry=entries.find(e=>e.ids===selectedSignature);
      $('structure-column').value=columnSelection?(selectedEntry?String(selectedEntry.index):'tracked'):'';
      $('structure-depth').hidden=!tracked;
      if(!tracked){if(depthRows.size){depthRows.clear();$('structure-depth-rows').replaceChildren();}return;}
      const activeIndex=columnSelection.ids.indexOf(activeAtomId);
      set('structure-depth-title',tracked.atoms.length+' 个原子 · 正在看 '+number(activeIndex));
      const rowsKey=[...depthRows.keys()].join(',');
      if(rowsKey!==columnSelection.ids.join(',')){
        depthRows.clear();
        const rows=tracked.atoms.map((a,i)=>{
          const button=document.createElement('button'),name=document.createElement('span'),track=document.createElement('span'),marker=document.createElement('span');
          button.type='button';button.className='depth-row';button.dataset.atomId=a.id;
          name.className='depth-name';name.textContent=number(i);track.className='depth-track';marker.className='depth-marker';
          track.append(marker);button.append(name,track);
          button.addEventListener('click',()=>{activeAtomId=a.id;redraw();});
          depthRows.set(a.id,{button,marker});return button;
        });
        $('structure-depth-rows').replaceChildren(...rows);
      }
      // One lane per fixed atom ID. Only horizontal position encodes depth.
      // All lanes share the same crystal-size scale; atoms never get exploded.
      tracked.atoms.forEach((a,i)=>{
        const row=depthRows.get(a.id),percent=(s.geometry.extent-a.view[2])/(2*s.geometry.extent)*100;
        row.marker.style.left=C.clamp(percent,0,100)+'%';
        row.button.setAttribute('aria-pressed',String(a.id===activeAtomId));
        row.button.setAttribute('aria-label','原子 '+number(i)+'，当前视向深度 z/a = '+a.view[2].toFixed(3));
        row.button.title='原子 '+number(i)+' · z/a = '+a.view[2].toFixed(3);
      });
      $('structure-column-next').disabled=tracked.atoms.length<2;
      set('structure-column-status',tracked.atoms.length===1?'正在追踪一个原子。':tracked.coincident?'这些原子在当前视图中重合；点编号，逐个查看前后位置。':'这些原子在当前视图中已分开；编号仍对应你选中的同一批原子。');
    }
    function drawLayers(data,width,height){
      const compact=presentation?.compact;
      const models=compact?[current.crystal]:['FCC','HCP'];
      const size=Math.min(width/models.length,height-(compact?0:38)),unit=size/4.14;
      const y=height/2+(compact?0:12),r=unit*.158;
      function circle(x,y,r,color,fill){
        ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);
        if(fill){ctx.fillStyle=color;ctx.fill();}
        else{ctx.strokeStyle=color;ctx.lineWidth=1.35;ctx.stroke();}
      }
      models.forEach((name,i)=>{
        const x=width*(i+.5)/models.length;
        const [base,row]=data[name];
        if(!compact){
          ctx.textAlign='center';ctx.textBaseline='middle';
          ctx.fillStyle='#254d67';ctx.font='600 13px system-ui, sans-serif';
          const site=(name==='FCC'?'ABC':'ABA')[layer-1];
          ctx.fillText(name+'  ·  '+site,x,y-size/2-14);
        }
        for(const p of base)circle(x+unit*p[0],y-unit*p[1],1.46*r,'#7096bc',false);
        for(const p of row){
          const px=x+unit*p[0],py=y-unit*p[1];
          const fill=ctx.createRadialGradient(px-.33*r,py-.4*r,0,px,py,r);
          fill.addColorStop(0,'#c8e7e4');fill.addColorStop(.52,'#4e9a98');fill.addColorStop(1,'#227477');
          circle(px,py,r,fill,true);
        }
      });
      const text=layer===1?'第一层对齐，记住蓝圈的位置。':layer===2?'第二层都在 B 位，对着同一组空隙。':
        'FCC 落在 C 位，HCP 回到第一层的 A 位。';
      set('layer-result',text);
      set('layer-hint',data.side?'沿层内密排方向侧看 · 同列原子会重叠':'沿密排层法向看 · 比较圆心位置');
      canvas.setAttribute('aria-label','FCC 与 HCP 密排层对照，空圈标记第一层，实心点标记当前层。'+text);
      canvas.setAttribute('aria-hidden',String(!!compact));
      if(compact)set('crystal-pip-direction','第'+layer+'层 · '+(current.crystal==='FCC'?'ABC':'ABA')[layer-1]);
    }
    function update(state){
      lastState=state;
      const rect=canvas.getBoundingClientRect(),width=rect.width,height=rect.height;
      if(!width||!height)return;
      const dpr=Math.min(window.devicePixelRatio||1,1.5),nextMetric=state.crystal+':'+state.cOverA;
      const switched=metricKey&&metricKey!==nextMetric;
      if(switched){reference=null;clearColumn();}
      metricKey=nextMetric;
      const frameKey=()=>JSON.stringify([state,width,height,dpr,reference,columnSelection,activeAtomId]);
      const key=frameKey();if(key===lastKey)return;
      const restoring=restorePending;
      if(!geometries.has(metricKey))geometries.set(metricKey,S.structure(state.crystal,state.cOverA));
      current=S.scene(state,geometries.get(metricKey));renderCount++;
      if(restorePending){restorePending=false;restore(state,current);}
      if((switched||restoring)&&state.linkedReference!==undefined)
        reference=referenceFor(current,state.linkedReference);
      lastKey=restoring||switched?frameKey():key;
      const peeking=!!state.previewing;
      const s=current,locked=S.referenceView(s,reference),tracked=S.columnView(s,columnSelection);
      const temporary=peeking&&!locked?S.referenceView(s,previewReference):null;
      $('peek-tools').hidden=!T||!(peeking||tracked?.coincident&&tracked.atoms.length>1);
      $('structure-card').classList.toggle('peeking',peeking);
      set('peek-note',peeking?'松开回到原角度':'看黄圈里的原子如何分开');
      set('peek',peeking?'松开复原':'按住轻倾');
      const band=state.band,section=band&&T.bandPlane(s,band);
      const plane=section||(locked?locked.plane:temporary?temporary.plane:s.plane);
      const extent=s.geometry.extent,scale=Math.min(width,height)*.39/extent;
      const selectedIds=new Set(tracked?tracked.atoms.map(a=>a.id):[]);
      const pixelsX=Math.round(width*dpr),pixelsY=Math.round(height*dpr);
      if(canvas.width!==pixelsX)canvas.width=pixelsX;
      if(canvas.height!==pixelsY)canvas.height=pixelsY;
      ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,width,height);
      const available=!!(T&&s.comparison?.active);
      if(s.comparison?.parkLayers)parkedLayer=layer||parkedLayer;
      else{
        if(available&&!state.band&&parkedLayer)layer=parkedLayer;
        parkedLayer=0;
      }
      if(!available)layer=0;
      const layers=layer&&T.layerProjection(s,layer);
      if(!layers)layer=0;
      $('layer-tools').hidden=!available;
      $('layer-reading').hidden=!layers;
      $('band-reading').hidden=!section||!!layers;
      $('structure-card').classList.toggle('show-layers',!!layers);
      layerButtons.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===layer)));
      if(layers){
        hitColumns=[];
        set('structure-model',s.crystal);
        set('structure-direction','密排层对照 · '+S.label(s.directionIndices));
        if(presentation)presentation.update(s,reference);
        drawLayers(layers,width,height);
        return;
      }
      set('layer-hint','逐层对照 FCC 与 HCP 的密排位置');
      const xy=p=>[width/2+p[0]*scale,height/2-p[1]*scale];
      const path=points=>{ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(...xy(p)):ctx.moveTo(...xy(p)));ctx.closePath();};
      ctx.lineWidth=1;
      for(const [a,b] of s.geometry.edges){
        ctx.strokeStyle=(s.vertices[a][2]+s.vertices[b][2])<0?'#98aaad58':'#7d959aa3';
        ctx.beginPath();ctx.moveTo(...xy(s.vertices[a]));ctx.lineTo(...xy(s.vertices[b]));ctx.stroke();
      }
      // Low-saturation blue, 16% fill alpha. This is the computed g.r=m section.
      if(plane){
        path(plane.view);
        ctx.fillStyle=section?band.color+'29':'#8aaec829';ctx.fill();
        ctx.strokeStyle=section?band.color:'#6c93b1a0';ctx.lineWidth=section?1.9:1.2;ctx.stroke();
      }
      const radius=atomRadius(Math.min(width,height));
      hitColumns=[];
      for(let index=0;index<s.columns.length;index++){
        const column=s.columns[index],[x,y]=xy(column.view),depth=C.clamp((column.view[2]+extent)/(2*extent),0,1);
        hitColumns.push({x,y,index});
        const containsSelection=column.atoms.some(a=>selectedIds.has(a.id));
        const onPlane=plane&&column.atoms.some(a=>Math.abs(C.dot(plane.g,a.position)-plane.offset)<S.POINT_EPS);
        const dimmed=tracked ? !containsSelection : section&&!onPlane;
        ctx.globalAlpha=dimmed ? 0.3 : 1;
        ctx.beginPath();ctx.arc(x,y,radius,0,2*Math.PI);
        const light=ctx.createRadialGradient(x-radius*.32,y-radius*.36,radius*.03,x,y,radius);
        // Hue encodes ONE site versus a true coincident projection column.
        // Lightness still encodes front/back depth, never the number of sites.
        // A disk overlap alone does not turn separate columns blue.
        const overlapping=column.atoms.length>1;
        light.addColorStop(0,overlapping?'#e8eef7':'#e6f3f0');
        light.addColorStop(.35,overlapping?
          `rgb(${Math.round(154-depth*44)},${Math.round(174-depth*38)},${Math.round(202-depth*32)})`:
          `rgb(${Math.round(148-depth*42)},${Math.round(187-depth*37)},${Math.round(187-depth*32)})`);
        light.addColorStop(1,overlapping?
          `rgb(${Math.round(95-depth*36)},${Math.round(123-depth*35)},${Math.round(164-depth*32)})`:
          `rgb(${Math.round(91-depth*36)},${Math.round(142-depth*39)},${Math.round(146-depth*35)})`);
        ctx.fillStyle=light;ctx.fill();
        ctx.strokeStyle=onPlane?(section?band.color:'#6289a7'):'#648f965e';ctx.lineWidth=onPlane?1.4:.6;ctx.stroke();
      }
      ctx.globalAlpha=1;
      if(tracked){
        // Rings are selection overlays at exact projected sites, not substitute atoms.
        const markers=tracked.atoms.map((a,i)=>({a,i})).sort((p,q)=>Number(p.a.id===activeAtomId)-Number(q.a.id===activeAtomId));
        markers.forEach(({a,i})=>{
          const [x,y]=xy(a.view),active=peeking||a.id===activeAtomId;
          // Mathematical columns can separate before their rendered disks do.
          // A dashed ring means the selected center is behind a nearer marker.
          const occluded=s.columns.some(c=>c.view[2]>a.view[2]+S.POINT_EPS&&Math.hypot(c.view[0]-a.view[0],c.view[1]-a.view[1])*scale<radius);
          ctx.beginPath();ctx.arc(x,y,radius+(active?4:2.5),0,2*Math.PI);
          ctx.setLineDash(active&&occluded?[2,2]:[]);ctx.strokeStyle=active?'#ac873b':'#d0ba78';ctx.lineWidth=active?2:1;ctx.stroke();ctx.setLineDash([]);
          const crowded=tracked.atoms.some(b=>b.id!==a.id&&Math.hypot(b.view[0]-a.view[0],b.view[1]-a.view[1])*scale<2*radius+10);
          if(peeking){
            // Only the two depth extremes receive a label, and only if clear.
            if(crowded||occluded)return;
            const depths=tracked.atoms.map(p=>p.view[2]);
            const word=a.view[2]===Math.max(...depths)?'近':a.view[2]===Math.min(...depths)?'远':'';
            const lx=[x+radius+13,x-radius-13].find(px=>px>9&&px<width-9&&
              !s.columns.some(c=>{const [cx,cy]=xy(c.view);return Math.hypot(cx-px,cy-y)<radius+8;}));
            if(word&&lx!==undefined){
              ctx.font='500 12px "PingFang SC", "Hiragino Sans GB", "Arial Unicode MS", sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
              ctx.strokeStyle='#ffffffed';ctx.lineWidth=3;ctx.strokeText(word,lx,y);ctx.fillStyle='#755121';ctx.fillText(word,lx,y);
            }
          }else if(!crowded||active){
            ctx.font='600 12px system-ui, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
            const label=number(i),lx=x+radius+8,ly=y-radius-5;
            ctx.strokeStyle='#ffffffee';ctx.lineWidth=3;ctx.strokeText(label,lx,ly);ctx.fillStyle='#88672b';ctx.fillText(label,lx,ly);
          }
        });
      }
      if(locked&&!peeking){
        // Exact locked DIRECT direction through the region center; +view.z
        // collapses to a dot, -view.z to a cross. Camera remains the main R.
        const [x,y]=xy(C.scale(locked.axis,extent*.93)),cx=width/2,cy=height/2,dx=x-cx,dy=y-cy,len=Math.hypot(dx,dy);
        ctx.strokeStyle='#617f9c';ctx.fillStyle='#617f9c';ctx.lineWidth=1.3;ctx.beginPath();
        if(len<3){ctx.arc(cx,cy,3.5,0,2*Math.PI);ctx.stroke();ctx.beginPath();
          if(locked.axis[2]>0){ctx.arc(cx,cy,1,0,2*Math.PI);ctx.fill();}
          else{ctx.moveTo(cx-2,cy-2);ctx.lineTo(cx+2,cy+2);ctx.moveTo(cx+2,cy-2);ctx.lineTo(cx-2,cy+2);ctx.stroke();}
        }else{
          ctx.setLineDash([4,3]);ctx.moveTo(cx,cy);ctx.lineTo(x,y);ctx.stroke();ctx.setLineDash([]);
          const ux=dx/len,uy=dy/len;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x-7*ux+3*uy,y-7*uy-3*ux);ctx.lineTo(x-7*ux-3*uy,y-7*uy+3*ux);ctx.closePath();ctx.fill();
        }
      }
      // Keep the miniature legible; the full calculated basis triad remains in
      // the expanded/desktop view. No projected lattice site is removed.
      if(!peeking&&(!presentation||!presentation.compact)){
      const basis=s.crystal==='HCP'?C.transpose(C.bases(s.ca).A):C.I3,names=s.crystal==='HCP'?['a₁','a₂','c']:['x','y','z'];
      const origin=[40,height-40],labels=[];
      // A pair of basis arrows may project onto exactly the same line.
      // Move only their text. The vector endpoints must stay at R·a_i.
      const axisLabel=(text,x,y)=>{
        const positions=[0,-12,12,-24,24];
        const dy=positions.find(d=>y+d>=7 && y+d<=height-7 &&
          labels.every(p=>Math.abs(p.x-x)>=13||Math.abs(p.y-y-d)>=11));
        y+=dy??0;
        labels.push({text,x,y});
      };
      ctx.lineWidth=.9;ctx.strokeStyle='#85959d';ctx.fillStyle='#627981';
      ctx.font='10px system-ui, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
      basis.forEach((v,i)=>{
        const r=C.mv(s.R,C.unit(v)),dx=r[0]*22,dy=-r[1]*22,len=Math.hypot(dx,dy),end=[origin[0]+dx,origin[1]+dy];ctx.beginPath();
        if(len<.4){ctx.arc(...origin,2.5,0,2*Math.PI);ctx.stroke();
          if(r[2]>0){ctx.beginPath();ctx.arc(...origin,.8,0,2*Math.PI);ctx.fill();}
          else{ctx.beginPath();ctx.moveTo(origin[0]-2,origin[1]-2);ctx.lineTo(origin[0]+2,origin[1]+2);ctx.moveTo(origin[0]+2,origin[1]-2);ctx.lineTo(origin[0]-2,origin[1]+2);ctx.stroke();}
          axisLabel(names[i],origin[0]-11,origin[1]+11);
        }else{
          ctx.moveTo(...origin);ctx.lineTo(...end);ctx.stroke();
          const ux=dx/len,uy=dy/len;ctx.beginPath();ctx.moveTo(...end);ctx.lineTo(end[0]-4*ux+2*uy,end[1]-4*uy-2*ux);ctx.lineTo(end[0]-4*ux-2*uy,end[1]-4*uy+2*ux);ctx.closePath();ctx.fill();axisLabel(names[i],end[0]+ux*8,end[1]+uy*8);
        }
      });
      for(const {text,x,y} of labels)ctx.fillText(text,x,y);
      }
      set('structure-model',s.crystal);
      const direction=s.directionIndices?S.label(s.directionIndices):'自由取向';set('structure-direction','视角 · '+direction);
      set('structure-caption',s.geometry.description+' · '+s.atoms.length+' 个原子 / '+s.columns.length+' 个投影列');
      const offAxis=s.selectedAngle!==null&&s.selectedAngle>S.ALIGN_EPS;
      if(!peeking){
        set('structure-selected',s.selectedIndices?'所选图面：'+S.label(s.selectedIndices)+(offAxis?' · 偏离视轴 '+(s.selectedAngle*180/Math.PI).toFixed(1)+'°':' · 与视轴对齐'):'尚未选择局部图面');
        $('structure-selected').hidden=!offAxis;
      }
      const planeName=plane?S.label(plane.indices,true):null;
      const kind=s.crystal==='HCP'?(plane?(plane.indices[0]===0&&plane.indices[1]===0?'基面':plane.indices[3]===0?'柱面':'锥面'):''):'';
      set('structure-plane',locked?(plane?'锁定几何'+(kind||'晶面')+' '+planeName+' · 随晶体保留。':'已锁定晶向，没有对应的高亮面。'):
        plane?'高亮几何'+(kind||'晶面')+' '+planeName+'：法向与视轴平行。':'没有正对图例中的晶面。');
      const free=s.directionIndices?'':'晶体坐标单位视向 ('+s.viewAxis.map(v=>v.toFixed(3)).join(', ')+')。';
      const comparison=s.comparison&&s.comparison.active?'与主图保持 FCC/HCP 对照方位。':'';
      set('structure-note',free+comparison+(s.crystal==='HCP'?'理想 c/a = √(8/3)。同指数的晶向和面法向一般不同。':'以 a = 1 为单位。圆点是同种原子。'));
      if(section){
        $('band-reading').style.borderColor=band.color;
        set('band-plane','所选'+(kind||'晶面')+' '+planeName);
        const incidence=Math.abs(C.dot(plane.normal,s.viewAxis));
        const relation=incidence<S.ALIGN_EPS?'视线沿面，截面投影成线。':
          C.norm(C.cross(plane.normal,s.viewAxis))<S.ALIGN_EPS?'视线垂直于面，正看截面。':'斜对晶面，试试转动球。';
        set('band-explain',relation);
        set('structure-plane','带中心线的允许代表反射 '+S.label(band.reflection,true)+(band.indices.join()!==band.reflection.join()?' · '+planeName+' 一级消光':'')+'。'+(locked?.plane?'清除选带后恢复锁定面。':''));
      }
      set('structure-legend','青绿圆点：单个原子 · 蓝灰圆点：重叠原子列 · 明暗表示前后深度'+(section?' · 同色描边表示该列有原子位于所选截面上':plane?' · 淡蓝色区域为几何面':'')+(locked?' · 蓝色线标记为锁定晶向（正对时为点或叉）':'')+(tracked?' · 黄圈为追踪位置，虚圈表示前方圆点遮挡':''));
      canvas.setAttribute('aria-label',s.crystal+' 晶体结构，'+direction+'，'+(planeName?'几何面 '+planeName+' '+(section?'选带高亮':locked?'锁定':'高亮'):'无晶面高亮')+'。'+s.atoms.length+' 个计算原子，'+s.columns.length+' 个投影列。请使用下方原子列选择控件查看深度。');
      canvas.setAttribute('aria-hidden',String(Boolean(presentation&&presentation.compact)));
      if(peeking){
        set('structure-direction','轻倾 '+(state.previewAngle*180/Math.PI).toFixed(1)+'° · '+tracked.atoms.length+' 个原子');
        set('structure-plane',plane?'随晶体保留几何面 '+planeName:'轻倾时保持原子追踪。');
        if(locked)set('structure-reference','参考 '+S.label(locked.indices)+' 已锁定 · 当前偏离 '+(locked.angle*180/Math.PI).toFixed(1)+'°');
      }else updateControls(s,locked,tracked);
      if(presentation)presentation.update(s,reference);
    }
    return {update,writeURL,peekPose,exitLayers(){layer=parkedLayer=0;lastKey='';},get current(){return current;},get renderCount(){return renderCount;},
      get reference(){return reference;},get columnSelection(){return columnSelection;},get activeAtomId(){return activeAtomId;}};
  }
  window.LinkedCrystalView={create};
})();
