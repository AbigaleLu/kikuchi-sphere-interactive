// Rotations use the overview. At rest each slot owns at most one bitmap.
window.createKikuchiTextures = () => {
  const atlas = new window.KikuchiTextureSlot();
  const detail = new window.KikuchiTextureSlot();
  let pack, drawPaths;
  return {
    load(next, progress, key) {
      pack = next;
      drawPaths = window.teachingOverview?.(key);
      return drawPaths ? true : atlas.load(pack.atlas, pack.fallback, progress);
    },
    clear() {
      drawPaths = null;
      atlas.clear();
      detail.clear();
    },
    clearDetail() {
      detail.clear();
    },
    hasDetail() {
      return Boolean(detail.image || detail.request);
    },
    loadDetail(index, progress) {
      const face = pack.faces[index];
      return detail.load(face.detail, face.fallback, progress);
    },
    draw(ctx, index, selected) {
      const { size, rect } = pack.faces[index];
      if (index === selected && detail.image) ctx.drawImage(detail.image, 0, 0, ...size);
      else if (drawPaths) drawPaths(ctx, index);
      else ctx.drawImage(atlas.image, ...rect, 0, 0, ...size);
    },
  };
};
