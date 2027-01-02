"""Bake the static G12 dial, meter sprites and one small R8 coverage mask."""
from pathlib import Path
import base64, io, json, zlib
import xml.etree.ElementTree as ET
import resvg_py
from PIL import Image, ImageChops, ImageDraw, ImageFont

art = Path(__file__).resolve().parent
src = art/'track8'
dest = art.parent/'apps/mtrack_oem/hud'
out = {}
ns = '{http://www.w3.org/2000/svg}'
ET.register_namespace('', ns[1:-1])
ET.register_namespace('xlink', 'http://www.w3.org/1999/xlink')


def render(svg):
    return Image.open(io.BytesIO(resvg_py.svg_to_bytes(svg_string=svg))).convert('RGBA')


def sprite(name, image, *metadata):
    data = base64.b64encode(zlib.compress(image.tobytes(), 9)).decode()
    out[name] = [*image.size, data, *metadata]


for page in ['trip','engine','setup','track']:
    root = ET.parse(src/(page+'.svg')).getroot()
    get = lambda key: root.find(f'.//*[@id="{key}"]')
    draw = lambda: render(ET.tostring(root,encoding='unicode'))
    face = draw()
    assert face.size == (1920,660)
    sprite(page,face,1.93,960,637)
    if page not in ('trip','track'):
        continue
    for key in ('fuel','oil'):
        rect = get(key+'-levelLevel')[0]
        rect.set('y','447')
        lit = draw()
        rect.set('y','625')
        box = ImageChops.difference(lit.convert('RGB'),face.convert('RGB')).getbbox()
        sprite(key if page=='trip' else ('leftFuel' if key=='fuel' else 'trackOil'),lit.crop(box),*box[:2])
        print(page,key,box)
    if page=='trip':
        transform = get('instruments').get('transform')
        d = get('ramp')[0].get('d')
        mask = render(f'<svg xmlns="{ns[1:-1]}" width="1920" height="660"><path fill="white" transform="{transform}" d="{d}"/></svg>').getchannel('A')
        left,top,right,bottom = mask.getbbox()
        assert left>=1040 and top>=104 and right<=1536 and bottom<=632
        sprite('mask',mask.crop((1040,104,1536,632)),1040,104)
        print('RPM mask',mask.getbbox())

glyphs=json.loads((src/'glyphs.json').read_text())
for key,h,scale,chars in [('gear',106,1,'PRNDSM-'),('pair',106,.91,'123456789'),
                          ('stage',31,1,'DSM'),('speed',50,.96,'0123456789-'),
                          ('fast',42,.96,'0123456789')]:
    for ch in chars:
        g=glyphs[ch]
        _,_,vw,vh=g['bbox']
        w=round(h*scale*vw/vh)
        fill='#cccbd7' if key=='stage' else '#faf9fd'
        sprite(key+ch,render(f'<svg xmlns="{ns[1:-1]}" width="{w}" height="{h}" viewBox="0 0 {vw} {vh}" preserveAspectRatio="none"><path d="{g["d"]}" fill-rule="evenodd" fill="{fill}"/></svg>'))

font=ImageFont.truetype(str(art/'BarlowSemiCondensed-SemiBold.ttf'),30)
for ch in '0123456789.-+ %ABCDEFGHIJKLMNOPQRSTUVWXYZkmh':
    advance=round(font.getlength(ch))
    im=Image.new('RGBA',(advance+4,38))
    ImageDraw.Draw(im).text((2,30),ch,font=font,fill='#f6f9ff',anchor='ls')
    sprite('label'+ch,im,advance)
(dest/'track8.json').write_text(json.dumps(out,separators=(',',':')))
