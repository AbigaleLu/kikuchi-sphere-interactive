"""Rasterize production-JS face geometry using the recovered HCP Pillow pipeline.
No lattice, symmetry, extinction or 3D geometry is calculated in this file.
"""
import json, math, os, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
root=Path(__file__).resolve().parents[1]
job=json.loads(Path(sys.argv[1]).read_text())
def font_path(bold=False):
    configured=os.environ.get('KIKUCHI_FONT_BOLD' if bold else 'KIKUCHI_FONT_REGULAR')
    names=[configured, '/usr/share/fonts/truetype/dejavu/DejaVuSans'+('-Bold' if bold else '')+'.ttf',
        '/System/Library/Fonts/Supplemental/Arial'+(' Bold' if bold else '')+'.ttf']
    for name in names:
        if name and Path(name).is_file():return name
    raise RuntimeError('Set KIKUCHI_FONT_REGULAR and KIKUCHI_FONT_BOLD to TrueType fonts.')
S=2
def inside(p,poly,margin=0):
    signs=[]
    for a,b in zip(poly,poly[1:]+poly[:1]):
        d=(b[0]-a[0],b[1]-a[1]);q=(p[0]-a[0],p[1]-a[1])
        signs.append((d[0]*q[1]-d[1]*q[0])/math.hypot(*d))
    return min(signs)>=margin-1e-6 or max(signs)<=-margin+1e-6
records=[]
for face in job['faces']:
    width,height=face['size'];poly=face['imagePolygon']
    image=Image.new('RGBA',(width*S,height*S),'white');draw=ImageDraw.Draw(image)
    for line in face['lines']:
        a,b=line['points'];a=[x*S for x in a];b=[x*S for x in b]
        if line['dash']:
            length=math.dist(a,b)
            for start in range(0,math.ceil(length),19*S):
                end=min(start+12*S,length)
                p=[a[i]+(b[i]-a[i])*start/length for i in [0,1]];q=[a[i]+(b[i]-a[i])*end/length for i in [0,1]]
                draw.line([tuple(p),tuple(q)],fill=line['color'],width=3*S)
        else:draw.line([tuple(a),tuple(b)],fill=line['color'],width=4*S)
    occupied=[];rendered=[]
    for lab in face['labels']:
        primary=lab['primary'];size=56 if primary else 27
        font=ImageFont.truetype(font_path(primary),size*S)
        plain='['+''.join(str(abs(x)) for x in lab['indices'])+']'
        tw=draw.textlength(plain,font=font)/S
        th=(draw.textbbox((0,0),plain,font=font,anchor='lt')[3])/S
        x,y=lab['xy'];box=(x-tw/2-4,y-th/2-9,x+tw/2+4,y+th/2+4)
        corners=[(box[0],box[1]),(box[2],box[1]),(box[2],box[3]),(box[0],box[3])]
        if not all(inside(p,poly,2) for p in corners):
            if primary:raise RuntimeError('Primary label does not fit face '+str(face['id']))
            continue
        if any(box[0]<b[2]+4 and box[2]>b[0]-4 and box[1]<b[3]+4 and box[3]>b[1]-4 for b in occupied):continue
        occupied.append(box);rendered.append({**lab,'box':box,'fontSize':size})
        draw.rectangle(tuple(t*S for t in box),fill='white')
        left=(x-tw/2)*S;top=(y-th/2)*S
        draw.text((left,top),plain,font=font,fill='#17242B',anchor='lt')
        offset=1
        for index in lab['indices']:
            digits=str(abs(index))
            if index<0:
                a=draw.textlength(plain[:offset],font=font);b=draw.textlength(plain[:offset+len(digits)],font=font)
                draw.line([(left+a,top-4*S),(left+b,top-4*S)],fill='#17242B',width=2*S)
            offset+=len(digits)
    if sum(x['primary'] for x in rendered)!=1:raise RuntimeError('Missing unique primary label')
    mask=Image.new('L',image.size,0);ImageDraw.Draw(mask).polygon([tuple(t*S for t in p) for p in poly],fill=255)
    image.putalpha(mask)
    target=root/face['images']['HCP_original'];target.parent.mkdir(parents=True,exist_ok=True)
    image.resize((width,height),Image.Resampling.LANCZOS).save(target)
    records.append({'id':face['id'],'labels':rendered})
(root/'assets/hcp/labels.json').write_text(json.dumps(records,ensure_ascii=False,indent=2)+'\n')
print('Rendered 26 HCP facets; every main direction retained.')
