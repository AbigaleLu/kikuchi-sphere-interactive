// Display a matching overview while the full set arrives. Every completed
// face immediately uses the original lossless detail. The camera, click
// handling and final 26 images are the same as in the original full view.
window.createKikuchiTextures = () => {
  let slots = [], drawPaths = null, pack;
  const atlas = new window.KikuchiTextureSlot();
  function clear() {
    for (const slot of slots) slot.clear();
    slots = [];
    drawPaths = null;
    atlas.clear();
  }
  async function load(next, progress, key, first) {
    pack = next;
    const current = next.faces.map(() => new window.KikuchiTextureSlot(60000));
    slots = current;
    let loaded = 0;
    drawPaths = window.teachingOverview?.(key);
    const report = index => progress({
      loaded, total: current.length, index, available: Boolean(drawPaths || atlas.image)
    });
    if (drawPaths) report();
    // Let the scan overview use the connection before queueing ~18–24 MB
    // of details. Its failure is nonfatal. A switch cancels both stages.
    const scan = key === 'FCC' || key === 'BCC';
    if (scan) {
      const image = await atlas.load(next.atlas, next.fallback).catch(() => null);
      if (slots !== current) return false;
      if (image) report();
    }
    const indices = current.map((_,i)=>i);
    if (first > 0) indices.unshift(...indices.splice(first,1));
    // Day scans are much larger than the teaching images. Limit the
    // concurrent decodes and start a file's timeout only when it can run.
    let cursor = 0, failed = false;
    async function worker() {
      while (slots === current && !failed && cursor < indices.length) {
        const i = indices[cursor++];
        const { detail, fallback } = next.faces[i];
        if ((await current[i].load(detail, fallback)) && slots === current) {
          loaded++;
          report(i);
        }
      }
    }
    try {
      await Promise.all(Array.from({length:scan?4:indices.length},worker));
      if (slots !== current) return false;
      atlas.clear();
      drawPaths = null;
      return true;
    } catch (error) {
      failed = true;
      if (slots !== current) return false;
      // Keep any complete overview usable, never claim a failed face is HD.
      if (drawPaths || atlas.image) {
        for (const slot of current) if (!slot.image) slot.clear();
      } else clear();
      throw error;
    }
  }
  return {
    load, clear,
    draw(ctx, index) {
      const image = slots[index].image;
      if (image) ctx.drawImage(image, 0, 0);
      else if (drawPaths) drawPaths(ctx, index);
      else {
        const { rect, size } = pack.faces[index];
        ctx.drawImage(atlas.image, ...rect, 0, 0, ...size);
      }
    },
  };
};
