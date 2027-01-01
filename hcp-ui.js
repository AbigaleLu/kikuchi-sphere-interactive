/* Compact HCP metadata/copy adapter, based on the recovered HCP UI. No viewer or crystal math. */
window.HCPUI = {
  update(model) {
    const $=id=>document.getElementById(id),hcp=model==='HCP';
    $('edition-options').hidden=hcp;$('hcp-edition-note').hidden=!hcp;
    $('cubic-guide').hidden=hcp;$('hcp-guide').hidden=!hcp;
    $('guide-summary').textContent=hcp?'如何阅读 HCP 图册？':'这两种图纸有什么区别？';
    $('cubic-views').hidden=hcp;$('hcp-views').hidden=!hcp;
    $('legend-note').textContent=hcp?'颜色和线型区分晶面族；[uvtw] 标注晶向，横杠表示负指数。':'不同晶面族以颜色和线型区分。晶向以 [uvw] 标注；数字上方的横杠表示该指数为负。';
    $('panel-credit').textContent=hcp?'HCP 几何与图案：本项目计算 · 固定理想 c/a。FCC / BCC 原图来源见下方致谢。':'原始图纸与布局：Austin P. Day · 交互改编与数字模型 · AI 辅助：Codex Astra';
    window.KIKUCHI_HCP?.presets.forEach((p,i)=>{$('hcp-view-'+i).textContent=p.label;});
  },
  comparison(model,pair) {
    const $=id=>document.getElementById(id),valid=pair&&model!=='BCC';
    $('compare-crystal').hidden=!valid;$('compare-note').hidden=!valid;
    if(!valid)return;
    const target=model==='HCP'?'FCC':'HCP';
    $('compare-crystal').textContent='对照 '+target+' '+pair[target].label;
    $('compare-note').textContent=pair.id==='normal'?'正看密排层':'沿密排方向看';
  }
};
