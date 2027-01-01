/* Lightweight teaching diagrams only. The paths use the same pixel
 * coordinates as the full-resolution face PNGs. The main viewer still owns
 * the projection, hit test, clipping and highlight. No load-time PDF parser. */
window.createVectorOverview = (model) => {
  const { Path2D, DOMMatrix, KikuchiOverviewPaths: source } = window;
  const hcp = model === 'HCP';
  const data = source?.[model], boxes = hcp ? window.KikuchiLabelBoxes : window.KikuchiCubicLabels?.[model];
  if (!data || !boxes || !Path2D?.prototype.addPath || !DOMMatrix) return null;
  try {
    const glyphs = source.glyphs.map(font => Object.fromEntries(
      Object.entries(font).map(([char, path]) => [char, new Path2D(path)])
    ));
    const shapes = data.shapes || source.shapes;
    const backplates = shapes.map(({w,h,r}) => {
      const path = new Path2D();
      if (r) path.roundRect(0, 0, w, h, r);
      else path.rect(0, 0, w, h);
      return path;
    });
    const pages = data.lines.map((groups, id) => {
      const strokes = groups.map(([key, path]) => [...source.styles[key], new Path2D(path)]);
      const text = [];
      if (boxes[id].length !== data.labels[id].length) throw Error('Inconsistent label data');
      boxes[id].forEach(([x, y, x1], i) => {
        const index = Number(x1-x > (shapes[0].w + shapes[1].w) / 2);
        const shape = shapes[index], ink = new Path2D(), bars = [];
        const digits = data.labels[id][i].match(/-?\d/g);
        if (digits?.length !== (hcp ? 4 : 3)) throw Error('Missing signed index');
        text.push({index,x,y,ink,bars});
        const sx = shape.em / 8192, sy = (shape.ey || shape.em) / 8192;
        ['[', ...digits, ']'].forEach((token, j) => {
          const left = x + shape.x[j];
          if (token.startsWith('-')) {
            const [dx,dy,w,h] = shape.bar;
            bars.push([left + dx, y + dy, w, h]);
          }
          ink.addPath(glyphs[index][token.at(-1)], new DOMMatrix([sx,0,0,sy,left,y+shape.y]));
        });
      });
      return {strokes, text};
    });
    return function draw(ctx, id) {
      const {strokes, text} = pages[id];
      ctx.save();
      for (const [color, width, dash, cap, path] of strokes) {
        ctx.lineWidth = width;
        ctx.lineCap = cap;
        ctx.setLineDash(dash);
        ctx.strokeStyle = color;
        ctx.stroke(path);
      }
      ctx.setLineDash([]);
      for (const {index:i,x,y,ink,bars} of text) {
        ctx.save();
        ctx.translate(x,y);
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#fff';
        ctx.fill(backplates[i]);
        if (i && !hcp) {
          ctx.strokeStyle = '#d0d0d0';
          ctx.lineWidth = 1.7008;
          ctx.stroke(backplates[i]);
        }
        ctx.restore();
        ctx.fillStyle = hcp ? '#17242b' : i ? '#111' : '#202020';
        ctx.fill(ink);
        // Keep each minus bar a separate rectangle. Batching it with other
        // glyph contours can leave hairline bridges in some path rasterizers.
        for (const rect of bars) ctx.fillRect(...rect);
      }
      ctx.restore();
    };
  } catch {
    // Older engines may support only the basic Path2D operations. In that
    // case the original WebP → JPEG atlas loader remains authoritative.
    return null;
  }
};

// The Day scans and teaching maps have independent artwork.
window.teachingOverview = key => ['FCC_original','BCC_original','HCP_original'].includes(key)
  ? window.createVectorOverview(key.slice(0,3)) : null;
