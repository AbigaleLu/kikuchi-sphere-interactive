"""Audit the shipped cubic atlas from the two vector PDF pages through the web textures.

Run with Python 3 (numpy, pdfplumber, Pillow with WebP), Node and Poppler pdftoppm.
The supplied Day JPGs are visual references. Pixel equality for their web copies
does not certify their scientific content. All geometry checks target Strict.
"""
from itertools import product
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse
import json
import math
import subprocess

import numpy as np
import pdfplumber
from PIL import Image, ImageChops, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
PDF = ROOT / 'source/reference.pdf'
# Paths in the print master are rounded to 0.00005 pt. Face PNGs use 720 dpi.
TOL = 0.001
PX = 10


def model_data():
    program = """
      global.window = {};
      require('./model-drawings.js');
      require('./model-lite.js');
      const core = require('./science/core.js');
      const spatial = require('./science/spatial.js');
      const reflections = {}, maps = {};
      for (const id of ['FCC', 'BCC']) {
        maps[id] = spatial.bandMap(window.KIKUCHI_MODEL, id).bands;
        const rows = [];
        for (let h=-3; h<=3; ++h) for (let k=-3; k<=3; ++k) for (let l=-3; l<=3; ++l)
          if (h || k || l) rows.push(core.reflection(id, [h,k,l]));
        reflections[id] = rows;
      }
      console.log(JSON.stringify([window.KIKUCHI_MODEL, window.KIKUCHI_LITE.sets, reflections, maps]));
    """
    return json.loads(subprocess.check_output(['node', '-e', program], cwd=ROOT))


def strict_reflections(crystal, rows):
    """Enumerate first, reject extinct orders, then coalesce opposite rays and harmonics."""
    groups = {}
    indices = set(product(range(-3, 4), repeat=3)) - {(0, 0, 0)}
    assert {tuple(row['fullIndices']) for row in rows} == indices
    for row in rows:
        miller = tuple(row['fullIndices'])
        if crystal == 'FCC':
            allowed = len({v % 2 for v in miller}) == 1
            amplitude = 4
        else:
            allowed = sum(miller) % 2 == 0
            amplitude = 2
        assert row['allowed'] == allowed, miller
        assert abs(row['factor'] - allowed * amplitude**2) < 1e-10, miller
        assert abs(row['d'] * math.hypot(*miller) - 1) < 1e-12
        if allowed and next(v for v in miller if v) > 0:
            normal = tuple(v // math.gcd(*miller) for v in miller)
            if normal not in groups or math.hypot(*miller) < math.hypot(*groups[normal]):
                groups[normal] = miller
    return {normal: '{' + ''.join(map(str, sorted(map(abs, hkl), reverse=True))) + '}'
            for normal, hkl in groups.items()}


def signed_labels(page):
    """Read each individual overbar, which plain PDF text extraction loses."""
    chars = [c for c in page.chars if c['size'] > 4.5]
    bars = {(round((line['x0']+line['x1'])/2, 2), round(line['top'], 2))
            for line in page.lines if round(line['linewidth'], 5) in (0.39756, 0.24945)}
    assert len(chars) % 5 == 0
    for j in range(0, len(chars), 5):
        tokens = chars[j:j+5]
        start, end = tokens[0], tokens[-1]
        assert start['text'] == '[' and end['text'] == ']'
        baseline = page.height - start['matrix'][5]
        size = start['size']
        center = np.array([(start['x0'] + end['x1']) / 2, baseline - .36 * size])
        uvw = []
        for digit in tokens[1:4]:
            x = (digit['x0'] + digit['x1']) / 2
            y = baseline - .86 * size
            bar = next((b for b in bars if math.dist(b, (x, y)) < .01), None)
            if bar:
                bars.remove(bar)
            uvw.append(int(digit['text']) * (-1 if bar else 1))
        yield tuple(uvw), center, size > 7
    assert not bars, bars


def line_style(line):
    color = '#' + ''.join(f'{round(x*255):02x}' for x in line['stroking_color'])
    dashes = line['dash'][0] if line['dash'] else ()
    return color, tuple(dashes)


def audit_page(page, faces, legend, groups, bands, *, segment_faces=None):
    styles = {entry['label']: (entry['color'], tuple(map(float, entry['dash'].split())))
              for entry in legend}
    assert set(styles) == set(groups.values())
    # Include the exact JS geometry used for picking and drawing, in addition
    # to the independent enumeration and polygon intersection below.
    by_normal = {tuple(b['indices']): b for b in bands}
    assert len(by_normal) == len(bands) and by_normal.keys() == groups.keys()
    for normal, family in groups.items():
        b = by_normal[normal]
        assert b['family'] == family and b['color'] == styles[family][0]
        assert b['dashed'] == bool(styles[family][1])
        assert np.allclose(b['gHat'], normal / np.linalg.norm(normal))
    key = ''.join(c['text'] for c in page.chars if abs(c['size'] - 2.69291) < .0001)
    assert key == ''.join(styles) * 2
    swatches = sorted((l for l in page.lines if abs(l['linewidth'] - .680315) < .0001),
                      key=lambda l: l['x0'])
    assert [line_style(l) for l in swatches] == list(styles.values()) * 2
    segments = [l for l in page.lines if round(l['linewidth'], 4) in (.325, .55)]
    tracks = np.array([s['pts'] for s in segments])
    used = set()
    labels = list(signed_labels(page))
    centers = {uvw: pos for uvw, pos, main in labels if main}
    assert len(centers) == len(faces) == 26
    assert len(set(uvw for uvw, _, _ in labels)) == len(labels)
    transforms, offsets = {}, {}
    residuals = []
    for face in faces:
        direction = tuple(face['hkl'])
        assert face['label'] == '[' + ''.join(str(abs(v)) + ('\u0305' if v < 0 else '') for v in direction) + ']'
        xyz, uv = np.array(face['vertices']), np.array(face['imagePolygon'])
        n = np.array(face['normal'])
        assert np.linalg.norm(n - direction / np.linalg.norm(direction)) < 1e-12
        inward = np.cross(xyz[1]-xyz[0], xyz[2]-xyz[0])
        assert np.linalg.norm(inward / np.linalg.norm(inward) + n) < 1e-12
        assert np.linalg.det(uv[1:3] - uv[0]) > 0
        center = xyz.mean(axis=0)
        assert np.allclose(xyz @ n, center @ n) and np.allclose(center, n * (center @ n))
        offset = np.rint(centers[direction]*PX - uv.mean(axis=0)).astype(int)
        points = (uv + offset) / PX
        assert math.dist(points.mean(axis=0), centers[direction]) < TOL
        offsets[face['id']] = offset
        transforms[direction] = (points, xyz)
        for hkl, family in groups.items():
            signs = xyz @ hkl
            hits = []
            for i, current in enumerate(signs):
                prev = signs[i-1]
                if abs(current) < 1e-10:
                    hits.append(points[i])
                elif prev * current < -1e-10:
                    hits.append((current*points[i-1] - prev*points[i]) / (current-prev))
            if len(hits) < 2:
                continue
            assert len(hits) == 2
            errors = np.minimum(np.abs(tracks-hits).max(axis=(1, 2)),
                                np.abs(tracks-hits[::-1]).max(axis=(1, 2)))
            idx = int(errors.argmin())
            assert errors[idx] < TOL and idx not in used, (direction, hkl, errors[idx])
            assert line_style(segments[idx]) == styles[family], (direction, hkl)
            piece, = (s for s in by_normal[hkl]['segments'] if s['faceId'] == face['id'])
            endpoints = np.array([piece['from'], piece['to']])
            mapped = np.linalg.solve(xyz[:3].T, endpoints.T).T @ points[:3]
            assert min(np.abs(mapped - track).max() for track in
                       [tracks[idx], tracks[idx][::-1]]) < TOL, (direction, hkl)
            if segment_faces is not None:
                segment_faces[idx] = face['id']
            used.add(idx)
            residuals.append(errors[idx])
    assert len(used) == len(segments) == sum(len(b['segments']) for b in bands)
    for uvw, pos, main in labels:
        assert math.gcd(*uvw) == 1 and max(map(abs, uvw)) <= 3
        assert sum(np.dot(hkl, uvw) == 0 for hkl in groups) >= 2, uvw
        if main:
            continue
        # Intersect the actual carrier, not a sphere or a nearest-normal approximation.
        candidates = []
        for direction, (points, xyz) in transforms.items():
            if np.dot(direction, uvw) > 0:
                t = np.dot(xyz[0], direction) / np.dot(direction, uvw)
                candidates.append((t, direction))
        distance, direction = min(candidates)
        points, xyz = transforms[direction]
        weights = np.linalg.solve(xyz[:3].T, distance*np.array(uvw))
        anchor = weights @ points[:3]
        inward = points.mean(axis=0) - anchor
        # The print layout offsets small text by 3.5% of one edge to avoid clipping.
        expected = anchor + .035 * math.dist(*points[:2]) * inward / np.linalg.norm(inward)
        assert math.dist(expected, pos) < TOL, (uvw, expected, pos)
    print(f'{len(groups)} centerlines, {len(used)} segments, max coordinate error '
          f'{max(residuals):.6f} pt, {len(labels)} signed labels ({len(centers)} primary)')
    return offsets


def label_boxes(page, faces, offsets):
    """Use actual white backplates, including overbars and the offset small labels.

    Intersect each rectangle with all print polygons. A backplate can extend
    over an edge of the printed net. In the viewer, clipping is per facet.
    """
    rects = [c for c in page.curves if c['non_stroking_color'] == (1, 1, 1)]
    assert len(rects) == len(list(signed_labels(page)))
    output = [[] for _ in faces]
    for rect in rects:
        xy = np.array([rect['x0'], rect['top'], rect['x1'], rect['bottom']]) * PX
        x, y, u, v = xy
        corners = np.array([[x, y], [u, y], [u, v], [x, v]])
        centers = 0
        for face, result in zip(faces, output, strict=True):
            origin = offsets[face['id']]
            points = np.array(face['imagePolygon']) + origin
            if (u <= points[:, 0].min() or x >= points[:, 0].max()
                    or v <= points[:, 1].min() or y >= points[:, 1].max()):
                continue
            edges = np.roll(points, -1, axis=0) - points
            inward = np.stack([-edges[:, 1], edges[:, 0]], axis=1)
            signed = ((corners[:, None] - points) * inward).sum(axis=2)
            if (signed.max(axis=0) <= 0).any():
                continue
            centers += int((signed.mean(axis=0) >= 0).all())
            result.append((xy - np.tile(origin, 2)).round(2).tolist())
        assert centers == 1
    return output


def day_crop(face, crystal, offset, sources, size):
    """Reconstruct the archived measured Day registration, independently of generated PNGs."""
    uv = np.array(face['imagePolygon'])
    if crystal == 'FCC':
        # Both supplied sheets share the Strict layout, at a different scale and padding.
        part = 1 if offset[0] < 4200 else 2
        origin = 159.85523 if part == 1 else 457.49303
        target = ((uv+offset)/PX - [origin,113.3545]) * 793.5/74.84718 + [427,249]
        original = sources[f'FCCpage{part}']
        right = [0,-1] if part == 1 else [1,0]
    else:
        # Single net. Its 8 equatorial panel centers run from [-110] in 45° steps.
        # The polar panels sit directly above/below [010].
        x, y, z = face['hkl']
        u, v = (x,y) if (x or y) else (0,1)
        col = round((math.atan2(v,u)-3*math.pi/4)/(math.pi/4)) % 8
        rise = .5 + 1/(2*math.sqrt(3)) if len(uv) == 3 else 1
        row = -z * (rise if x or y else 2)
        center = [42,719.5] + 330.5 * np.array([col+.5, row+.5])
        ex = np.array([-v,u,0]) / math.hypot(u,v)
        ey = np.cross(ex, face['normal'])
        xyz = np.array(face['vertices'])
        scale = 330.5 / np.linalg.norm(xyz[0]-xyz[1])
        target = (xyz-xyz.mean(axis=0)) @ np.stack([ex,ey],axis=1) * scale + center
        original = sources['bcc_all2']
        right = [1,0]
    matrix = np.linalg.lstsq(np.column_stack([uv,np.ones(len(uv))]), target, rcond=None)[0]
    projected = np.array(face['textDirections'][crystal]) @ matrix[:2]
    assert np.linalg.norm(projected / np.linalg.norm(projected) - right) < 1e-5
    return original.transform(size, Image.Transform.AFFINE,
                              tuple(matrix.T.flatten()), Image.Resampling.BICUBIC)


def check_textures(faces, sets, crystal, offsets, rendered):
    names = ['FCCpage1','FCCpage2'] if crystal == 'FCC' else ['bcc_all2']
    sources = {name: Image.open(ROOT / f'assets/{name}.jpg').convert('RGB') for name in names}
    for key in [crystal+'_original', crystal]:  # Strict, Day
        pack = sets[key]
        thumbs = []
        for face, entry in zip(faces, pack['faces'], strict=True):
            assert face['images'][key] == entry['fallback']
            png = Image.open(ROOT / entry['fallback']).convert('RGBA')
            webp = Image.open(ROOT / entry['detail']).convert('RGBA')
            assert png.size == tuple(entry['size']) == webp.size
            mask = Image.new('L', png.size)
            ImageDraw.Draw(mask).polygon([tuple(p) for p in face['imagePolygon']], fill=255)
            for image in (png, webp):
                assert ImageChops.difference(mask, image.getchannel('A')).getbbox() is None
            delta = ImageChops.difference(png.convert('RGB'), webp.convert('RGB'))
            assert ImageChops.multiply(delta, mask.convert('RGB')).getbbox() is None
            offset = offsets[face['id']]
            if key.endswith('_original'):
                x, y = offset
                patch = rendered.crop((x, y, x + png.width, y + png.height))
                assert ImageChops.difference(patch, png.convert('RGB')).getbbox() is None
            else:
                # Bicubic interpolation of nearly identical floating-point coordinates
                # can change the last bit of a pixel channel.
                patch = day_crop(face, crystal, offset, sources, png.size)
                assert np.max(np.array(ImageChops.difference(patch, png.convert('RGB')))) <= 1
            thumb = Image.new('RGB', png.size, 'white')
            thumb.paste(png, mask=mask)
            thumbs.append(thumb.resize(entry['rect'][2:], Image.Resampling.LANCZOS))
        # Lossy atlases: match every tile against ALL candidate faces of its size.
        with Image.open(ROOT / pack['atlas']) as atlas, Image.open(ROOT / pack['fallback']) as jpeg:
            for i, entry in enumerate(pack['faces']):
                x, y, w, h = entry['rect']
                for image in (atlas, jpeg):
                    crop = image.crop((x, y, x+w, y+h)).convert('RGB')
                    errors = [np.mean(np.asarray(ImageChops.difference(crop, tile)))
                              if tile.size == crop.size else math.inf for tile in thumbs]
                    assert errors[i] < min(errors[:i] + errors[i+1:]), entry['detail']


def main():
    if not __debug__:
        raise RuntimeError('Run without -O so assertions are enabled')
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write-labels', action='store_true', help='regenerate cubic-labels.js')
    args = parser.parse_args()
    model, sets, rows, maps = model_data()
    masks = {}
    with pdfplumber.open(PDF) as pdf, TemporaryDirectory() as tmp:
        assert len(pdf.pages) == 2
        for crystal, page in zip(('FCC', 'BCC'), pdf.pages):
            print(crystal, end=': ')
            groups = strict_reflections(crystal, rows[crystal])
            offsets = audit_page(page, model['faces'], model['legends'][crystal], groups, maps[crystal])
            masks[crystal] = label_boxes(page, model['faces'], offsets)
            num = str(page.page_number)
            prefix = Path(tmp) / 'page'
            subprocess.run(['pdftoppm', '-r', '720', '-f', num, '-l', num, '-png',
                            '-singlefile', str(PDF), str(prefix)], check=True)
            with Image.open(prefix.with_suffix('.png')) as rendered:
                check_textures(model['faces'], sets, crystal, offsets, rendered)
            print('  26 Strict PDF crops, 26 Day registrations, 52 lossless details '
                  'and both overview formats checked')
    destination = ROOT / 'cubic-labels.js'
    script = ('// Generated from source/reference.pdf by scripts/verify-cubic-atlas.py --write-labels.\n'
              'window.KikuchiCubicLabels = ' + json.dumps(masks, separators=(',', ':')) + ';\n')
    if args.write_labels:
        destination.write_text(script, encoding='utf8')
    assert destination.read_text(encoding='utf8') == script, 'Run with --write-labels to update'
    print('All production band segments match PDF vectors. Label masks match both PDF pages.')


if __name__ == '__main__':
    main()
