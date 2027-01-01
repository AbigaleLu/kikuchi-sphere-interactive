/* Responsive presentation only. Move the existing card and Canvas; never own
 * crystal coordinates, orientation, reference locks, atom IDs, or URL state. */
(function(){
  'use strict';
  function create(redraw){
    const $=id=>document.getElementById(id),card=$('structure-card'),home=$('structure-card-home');
    const pip=$('crystal-pip'),slot=$('crystal-pip-slot'),open=$('crystal-pip-open');
    const dialog=$('crystal-dialog'),detail=$('crystal-dialog-slot'),close=$('crystal-dialog-close');
    // Older browsers retain the regular structure card rather than an unusable PiP.
    if(!card||!home||!pip||!slot||!open||!dialog||typeof dialog.showModal!=='function'||!window.matchMedia)return null;
    const media=window.matchMedia('(max-width: 1000px), (max-width: 1024px) and (max-height: 500px)');
    let mobile=false,expanded=false,scrollPosition=null;
    function dock(){
      (mobile?slot:home).append(card);
      pip.hidden=!mobile;
      redraw();
    }
    function finish(){
      expanded=false;
      open.setAttribute('aria-expanded','false');
      document.body.classList.remove('crystal-detail-open');
      dock();
      if(scrollPosition){window.scrollTo(scrollPosition.x,scrollPosition.y);scrollPosition=null;}
      if(mobile)open.focus({preventScroll:true});
    }
    function apply(){
      mobile=media.matches;
      document.body.classList.toggle('pip-mobile',mobile);
      // close is asynchronous in browsers. Finish exactly once via its event,
      // and keep opens guarded until the card has returned to its dock.
      if(expanded){if(dialog.open)dialog.close();}else dock();
    }
    open.addEventListener('click',()=>{
      if(!mobile||expanded)return;
      scrollPosition={x:window.scrollX,y:window.scrollY};
      expanded=true;detail.append(card);
      open.setAttribute('aria-expanded','true');
      document.body.classList.add('crystal-detail-open');
      detail.scrollTop=0;dialog.showModal();redraw();window.scrollTo(scrollPosition.x,scrollPosition.y);
      close.focus({preventScroll:true});
    });
    close.addEventListener('click',()=>dialog.close());
    dialog.addEventListener('close',finish);
    // A genuine backdrop tap closes; a scroll/drag never does.
    let pointer=null;
    const onBackdrop=event=>{
      const r=dialog.getBoundingClientRect();
      return event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom;
    };
    dialog.addEventListener('pointerdown',event=>{pointer={x:event.clientX,y:event.clientY,outside:onBackdrop(event)};});
    dialog.addEventListener('pointermove',event=>{if(pointer&&Math.hypot(event.clientX-pointer.x,event.clientY-pointer.y)>8)pointer=null;});
    dialog.addEventListener('pointercancel',()=>{pointer=null;});
    dialog.addEventListener('click',event=>{
      if(pointer&&pointer.outside&&onBackdrop(event)&&Math.hypot(event.clientX-pointer.x,event.clientY-pointer.y)<=8)dialog.close();
      pointer=null;
    });
    if(media.addEventListener)media.addEventListener('change',apply);else media.addListener(apply);
    apply();
    function update(scene,reference){
      const direction=scene.directionIndices?window.KikuchiStructure.label(scene.directionIndices):'自由取向';
      $('crystal-pip-model').textContent=scene.crystal;
      $('crystal-pip-direction').textContent=direction;
      const action=$('pip-action');
      if(action)action.textContent=scene.comparison?.active?'逐层看 ↗':'放大 ↗';
      $('crystal-pip-lock').hidden=!reference;
      open.setAttribute('aria-label','放大 '+scene.crystal+' 晶体结构视图，当前观察方向 '+direction+(reference?'，参考晶向已锁定':'')+(scene.comparison?.active?'，可逐层对照':''));
    }
    return {update,get compact(){return mobile&&!expanded;}};
  }
  window.CrystalPiP={create};
})();
