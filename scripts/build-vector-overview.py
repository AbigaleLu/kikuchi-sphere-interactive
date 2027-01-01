"""Build the light overview from the cubic print artwork and generated HCP facets.

Run with Python, pdfplumber, numpy, Pillow, pypdfium2 and Node. No font is
needed at runtime. The PDF audit matches each line to a computed band and
facet, and identifies the signed indices, including all individual overbars.
All paths are expressed in the existing face texture (u,v) coordinates.
"""
import argparse
import ctypes
import gzip
import json
from pathlib import Path
import runpy

import numpy as np
import pdfplumber
import pypdfium2 as pdfium
import pypdfium2.raw as pdfapi

HERE = Path(__file__).resolve().parent
audit = runpy.run_path(str(HERE / 'verify-cubic-atlas.py'))
PDF, PX = audit['PDF'], audit['PX']
OUTPUT = HERE.parent / 'overview-paths.js'


def glyph_paths():
    """Use only the bracket and digit outlines printed in the source PDF."""
    fonts = {}
    with pdfium.PdfDocument(PDF) as pdf:
        page = pdf[0]
        for obj in page.get_objects(filter=[pdfapi.FPDF_PAGEOBJ_TEXT]):
            font = pdfapi.FPDFTextObj_GetFont(obj)
            name = ctypes.create_string_buffer(150)
            pdfapi.FPDFFont_GetBaseFontName(font, name, 150)
            bold = name.value == b'DejaVuSans-Bold'
            if bold in fonts:
                continue
            assert bold or name.value == b'DejaVuSans'
            paths = {}
            for char in ('[012]' if bold else '[0123]'):
                path = pdfapi.FPDFFont_GetGlyphPath(font, ord(char), 1.0)
                data, part = '', 0
                for j in range(pdfapi.FPDFGlyphPath_CountGlyphSegments(path)):
                    seg = pdfapi.FPDFGlyphPath_GetGlyphPathSegment(path, j)
                    x = ctypes.c_float()
                    y = ctypes.c_float()
                    assert pdfapi.FPDFPathSegment_GetPoint(seg, ctypes.byref(x), ctypes.byref(y))
                    kind = pdfapi.FPDFPathSegment_GetType(seg)
                    data += ' ' if part else ['L', 'C', 'M'][kind]
                    # The origin in a PDF glyph is at the baseline, y points up.
                    data += f'{round(x.value * 8192)} {round(-y.value * 8192)}'
                    part = (part + 1) % 3 if kind == 1 else 0
                    if pdfapi.FPDFPathSegment_GetClose(seg):
                        assert not part
                        data += 'Z'
                assert data and not part
                paths[char] = data
            fonts[bold] = paths
    return [fonts[False], fonts[True]]


def labels(page, faces, offsets):
    """Reuse the lookup order of cubic-labels.js. Do not place labels by eye."""
    masks = audit['label_boxes'](page, faces, offsets)
    rects = [c for c in page.curves if c['non_stroking_color'] == (1, 1, 1)]
    chars = [c for c in page.chars if c['size'] > 4.5]
    bars = [l for l in page.lines if round(l['linewidth'], 5) in (0.39756, 0.24945)]
    codes, shapes = {}, {}
    for j, (rect, (uvw, _, main)) in enumerate(zip(rects, audit['signed_labels'](page), strict=True)):
        tokens = chars[j * 5:j * 5 + 5]
        signed = ''.join(str(v) for v in uvw)
        start = tokens[0]
        assert rect['x0'] < start['x0'] < rect['x1']
        baseline = page.height - start['matrix'][5]
        assert rect['top'] < baseline < rect['bottom']
        codes[round(rect['x0'] * PX, 2), round(rect['top'] * PX, 2)] = signed
        shape = dict(x=[round((c['x0'] - rect['x0']) * PX, 2) for c in tokens],
                     w=round(rect['width'] * PX, 2), h=round(rect['height'] * PX, 2),
                     r=round((rect['path'][0][1][0] - rect['x0']) * PX, 2),
                     y=round((baseline - rect['top']) * PX, 2), em=round(start['size'] * PX, 4))
        for k, value in enumerate(uvw):
            if value >= 0:
                continue
            digit = tokens[k+1]
            cx, cy = (digit['x0']+digit['x1'])/2, baseline - .86 * start['size']
            bar, = (b for b in bars if abs((b['x0']+b['x1'])/2-cx) < .01 and abs(b['top']-cy) < .01)
            bars.remove(bar)
            shape['bar'] = [round((bar['x0']-digit['x0']) * PX, 2),
                            round((bar['top']-rect['top']-bar['linewidth']/2) * PX, 2),
                            round(bar['width'] * PX, 2), round(bar['linewidth'] * PX, 3)]
        if main not in shapes:
            assert 'bar' in shape
            shapes[main] = shape
        for key in shape:
            assert np.allclose(shapes[main][key], shape[key], atol=.011), key
    assert not bars
    output = []
    for face, boxes in zip(faces, masks, strict=True):
        x, y = offsets[face['id']]
        output.append([codes[round(b[0]+x, 2), round(b[1]+y, 2)] for b in boxes])
    assert len(set(s for strings in output for s in strings)) == len(rects)
    return [shapes[False], shapes[True]], output


def lines(page, faces, offsets, membership, styles):
    """Preserve PDF painting order, including each dashed line's starting end."""
    pieces = [[] for _ in faces]
    folded = [l for l in page.lines if round(l['linewidth'], 5) == .25512
              and audit['line_style'](l)[0] == '#a0a0a0']
    segments = [l for l in page.lines if round(l['linewidth'], 4) in (.325, .55)]
    assert len(segments) == len(membership)
    for i, face in enumerate(faces):
        offset = offsets[face['id']]
        polygon = np.array(face['imagePolygon'])
        def add(line, cap):
            color, dash = audit['line_style'](line)
            # PDF page transform scales dash lengths by .5. pdfplumber
            # already returns the transformed points and stroke width.
            style = [color, round(line['linewidth'] * PX, 4), [round(x*PX*.5, 4) for x in dash], cap]
            if style not in styles:
                styles.append(style)
            key = styles.index(style)
            if not pieces[i] or pieces[i][-1][0] != key:
                pieces[i].append([key, ''])
            (x,y),(u,v) = np.array(line['pts']) * PX - offset
            pieces[i][-1][1] += f'M{x:.2f} {y:.2f}L{u:.2f} {v:.2f}'
        for j, line in enumerate(segments):
            if membership[j] == face['id']:
                add(line, 'round')
        for line in folded:
            ends = np.array(line['pts']) * PX - offset
            if all(np.linalg.norm(polygon - point, axis=1).min() < .02 for point in ends):
                add(line, 'butt')
    return pieces


def hexagonal(styles, cubic_shapes):
    """Use the verified four-index atlas, not the cubic PDF or a cubic projection."""
    base = HERE.parent / 'assets/hcp'
    geometry = json.loads((base / 'geometry.json').read_text())
    labels = json.loads((base / 'labels.json').read_text())
    pages, text, shapes = [], [], {}
    for face, entry in zip(geometry['faces'], labels, strict=True):
        assert face['id'] == entry['id']
        groups = []
        for line in face['lines']:
            # Width and dash lengths match scripts/render-hcp.py in face pixels.
            dash = list(map(int, line['dash'].split()))
            style = [line['color'], 3 if dash else 4, dash, 'butt']
            if style not in styles:
                styles.append(style)
            key = styles.index(style)
            if not groups or groups[-1][0] != key:
                groups.append([key, ''])
            (x,y),(u,v) = line['points']
            groups[-1][1] += f'M{x:.3f} {y:.3f}L{u:.3f} {v:.3f}'
        pages.append(groups)
        signs = []
        for item in entry['labels']:
            main = item['primary']
            a,b,c,d = item['box']
            w,h = c-a, d-b
            indices = item['indices']
            assert len(indices) == 4 and sum(indices[:3]) == 0
            assert max(map(abs,indices)) <= (2 if main else 3)
            signs.append(''.join(map(str,indices)))
            # The delivered HD artwork is unchanged. For the live vector
            # overview fit all SIX glyphs to the existing HCP backplate and
            # retain the renderer's separate 9 px upper strip for minus bars.
            font = cubic_shapes[int(main)]
            bracket = (font['x'][1]-font['x'][0]) / font['em']
            digit = (font['x'][2]-font['x'][1]) / font['em']
            em = (w-8) / (bracket*2 + digit*4)
            cell = digit*em
            shape = dict(w=round(w,2), h=round(h,2), r=0, em=round(em,4),
                         ey=round((h-13)/.892,4), y=round(9+(h-13)*.76/.892,3),
                         x=[4]+[round(4+bracket*em+k*cell,3) for k in range(5)],
                         bar=[0,4,round(cell,3),2])
            if main in shapes:
                assert abs(shapes[main]['w']-w) < .11 and abs(shapes[main]['h']-h) < .01
            else:
                shapes[main] = shape
        text.append(signs)
    return dict(labels=text, lines=pages, shapes=[shapes[False], shapes[True]])


def build():
    if not __debug__:
        raise RuntimeError('Run without -O so assertions are enabled')
    model, _, rows, maps = audit['model_data']()
    faces = model['faces']
    data = dict(glyphs=glyph_paths(), styles=[])
    with pdfplumber.open(PDF) as pdf:
        for crystal, page in zip(('FCC','BCC'), pdf.pages, strict=True):
            group = audit['strict_reflections'](crystal, rows[crystal])
            mapping = {}
            offsets = audit['audit_page'](page, faces, model['legends'][crystal],
                                          group, maps[crystal], segment_faces=mapping)
            shapes, text = labels(page, faces, offsets)
            assert data.setdefault('shapes', shapes) == shapes
            data[crystal] = dict(labels=text, lines=lines(page, faces, offsets, mapping, data['styles']))
    data['HCP'] = hexagonal(data['styles'], data['shapes'])
    return ('// Generated by scripts/build-vector-overview.py from source/reference.pdf and assets/hcp.\n'
            '// Strict artwork and DejaVu outlines: see ATTRIBUTION.md.\n'
            'window.KikuchiOverviewPaths=' + json.dumps(data, separators=(',', ':')) + ';\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='fail if the shipped paths differ')
    script = build()
    if parser.parse_args().check:
        assert OUTPUT.read_text() == script, 'Run scripts/build-vector-overview.py to refresh paths'
    else:
        OUTPUT.write_text(script)
    print(f'{OUTPUT.name}: {len(script)} bytes, {len(gzip.compress(script.encode()))} bytes gzip')
