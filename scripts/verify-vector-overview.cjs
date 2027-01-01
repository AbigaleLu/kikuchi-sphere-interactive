// Check production paths with an actual Canvas, separately from the fallback
// atlas tests. Compare to the lossless reference faces, not a screenshot.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {Path2D,DOMMatrix,createCanvas,loadImage}=require('@napi-rs/canvas');
const root=path.join(__dirname,'..'),window={Path2D,DOMMatrix};
for (const f of ['model-drawings','model-lite','model-hcp','cubic-labels','hcp-labels','overview-paths','vector-overview'])
  vm.runInNewContext(fs.readFileSync(path.join(root,f+'.js'),'utf8'),{window});
const hcpLabels=require('../assets/hcp/labels.json');
const payload=window.KikuchiOverviewPaths;
const styles=payload.styles;
const rgb=hex=>hex.slice(1).match(/../g).map(v=>parseInt(v,16));
const offset=(width,x,y)=>4*(Math.floor(y)*width+Math.floor(x));
const metrics={};
for(const [id,count,signs,expectedBars] of [['FCC',408,136,182],['BCC',792,208,267],['HCP',252,62,88]]){
  test(id+' vector pixels, all centreline segments, index signs and fidelity against lossless faces',async()=>{
    const draw=window.createVectorOverview(id),art=payload[id],isHex=id==='HCP';
    assert.equal(typeof draw,'function');
    const shapes=art.shapes||payload.shapes;
    const boxes=isHex?window.KikuchiLabelBoxes:window.KikuchiCubicLabels[id];
    const faces=(isHex?window.KIKUCHI_HCP:window.KIKUCHI_MODEL).faces;
    const source=window.KIKUCHI_LITE.sets[id+'_original'].faces;
    const labels=new Set(),bars=new Set();
    let total=0,error=0,strokes=0,smallest=1,maxError=0,samples=0;
    for(const f of faces) {
      const i=f.id,[w,h]=source[i].size;
      const canvas=createCanvas(w,h),ctx=canvas.getContext('2d');
      ctx.fillStyle='white';ctx.fillRect(0,0,w,h);
      draw(ctx,i);
      const actual=ctx.getImageData(0,0,w,h).data;
      const ref=await loadImage(path.join(root,source[i].detail));
      ctx.clearRect(0,0,w,h);ctx.drawImage(ref,0,0);
      const trusted=ctx.getImageData(0,0,w,h).data;
      let used=0,absolute=0;
      for(let j=0;j<trusted.length;j+=4){
        if(trusted[j+3]!==255)continue;
        used++;
        for(let c=0;c<3;c++)absolute+=Math.abs(actual[j+c]-trusted[j+c]);
      }
      const mae=absolute/(3*used);
      total+=used;error+=absolute;maxError=Math.max(maxError,mae);
      assert(mae < 9,id+' facet '+i+' average pixel error '+mae);
      for (const [style,d] of art.lines[i]){
        const [hex]=styles[style];
        if(hex==='#a0a0a0')continue; // print fold, not a band
        const color=rgb(hex);
        const matches=[...d.matchAll(/M(-?[\d.]+) (-?[\d.]+)L(-?[\d.]+) (-?[\d.]+)/g)];
        assert(matches.length>0);
        for(const m of matches){
          strokes++;
          const [x0,y0,x1,y1]=m.slice(1).map(Number);
          let common=0,visible=0;
          for(let k=1;k<100;k++){
            const x=x0+(x1-x0)*k/100,y=y0+(y1-y0)*k/100;
            const p=offset(w,x,y);
            if(trusted[p+3]<252||color.some((v,c)=>Math.abs(trusted[p+c]-v)>28))continue;
            visible++;
            if(color.every((v,c)=>Math.abs(actual[p+c]-v)<68))common++;
          }
          if(visible>5){
            const share=common/visible;
            smallest=Math.min(smallest,share);
            assert(share>.48,id+' '+i+' '+m[0]+' '+hex+' '+common+'/'+visible);
            samples+=visible;
          }
        }
      }
      for(const [j,label] of art.labels[i].entries()){
        const digits=label.match(/-?\d/g).map(Number),[x,y,x1,y1]=boxes[i][j];
        const primary=x1-x>(shapes[0].w+shapes[1].w)/2;
        const shape=shapes[Number(primary)];
        if(primary)assert.equal(digits.join(),f.hkl.join());
        if(isHex)assert.equal(digits.join(),hcpLabels[i].labels[j].indices.join());
        // A print backplate can span two facets. Every digit is checked on
        // the facet(s) where its overbar center actually falls inside the mask.
        labels.add(label);
        for(let n=0;n<digits.length;n++){
          const [dx,dy,width,height]=shape.bar;
          const cx=x+shape.x[n+1]+dx+width/2,cy=y+dy+height/2;
          if(cx<0 || cy<1 || cx>=w || cy>=h-1 || trusted[offset(w,cx,cy)+3]!==255)continue;
          const dark=(pixels)=>[-1,0,1].some(yy=>pixels[offset(w,cx,cy+yy)]<110);
          assert.equal(dark(actual),digits[n]<0,id+' vector minus '+label+' digit '+n);
          assert.equal(dark(trusted),digits[n]<0,id+' HD minus '+label+' digit '+n);
          if(digits[n]<0)bars.add(label+'/'+n);
        }
      }
    }
    assert.equal(strokes,count);
    assert.equal(labels.size,signs);
    if(expectedBars)assert.equal(bars.size,expectedBars);
    metrics[id]={facets:faces.length,segments:strokes,labels:labels.size,negativeDigits:bars.size,
      samples,minSampleFraction:smallest,pixels:total,meanAbsoluteError:error/(total*3),worstFacetMAE:maxError};
    console.log(JSON.stringify({id,...metrics[id]}));
  });
}
test('Only verified teaching packs have paths and unsupported engines safely fall back',()=>{
  assert.equal(window.createVectorOverview('day'),null);
  const old=window.Path2D;
  for(const unsupported of [undefined,class BrokenPath {addPath(){throw Error('disabled');}}]){
    window.Path2D=unsupported;
    assert.equal(window.createVectorOverview('FCC'),null);
  }
  window.Path2D=old;
});
