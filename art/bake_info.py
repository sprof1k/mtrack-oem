"""Bake the Mode info SVG from the demo with no example data or warning lamps."""
from pathlib import Path
import xml.etree.ElementTree as ET
import json, io, base64, zlib
import resvg_py
from PIL import Image, ImageDraw, ImageFont

here=Path(__file__).resolve().parent
ns='{http://www.w3.org/2000/svg}'
ET.register_namespace('',ns[1:-1])
root=ET.parse(here/'mode-info.svg').getroot()
root.attrib.update(width='1920',height='660',viewBox='0 0 1920 660')
# Grow 0.1.12 uniformly by 2.5%, anchored above the BMW strip.
# Source (980,650) remains at (960,637), above the native BMW row.
scale,dx,dy=1.025,-44.5,-29.25
transform=f'translate({dx} {dy}) scale({scale})'
group=ET.Element(ns+'g',transform=transform)
for x in list(root):
    if x.tag!=ns+'defs':
        root.remove(x)
        group.append(x)
root.append(group)
def get(id):
    return root.find(f'.//*[@id="{id}"]')
def render(src):
    return Image.open(io.BytesIO(resvg_py.svg_to_bytes(svg_string=src))).convert('RGBA')
def svg():
    return render(ET.tostring(root,encoding='unicode'))
out={}
def store(name,im,*meta):
    out[name]=[*im.size,base64.b64encode(zlib.compress(im.tobytes(),9)).decode(),*meta]
# Each caption follows the horizontal rail inward, clear of the rounded lens.
for n,shift in [(33,24),(69,-24)]:
    label=get('altpart_'+str(n))
    assert label.get('transform') is None
    label.set('transform',f'translate({shift} 0)')
# The reference contains only a fixed tank level. Bake unlit and lit rails.
for n in [39,72]:
    get('altpart_'+str(n)).attrib.update(opacity='0.21')
base=svg()
for n in [39,72]:
    get('altpart_'+str(n)).attrib.update(opacity='1')
lit=svg()
for name,x in [('fuel',339),('oil',1440)]:
    store(name,lit.crop((x,425,x+143,614)),x,425)
# Only the two rail silhouettes are sampled by the fragment shader.
paths=[get('alt-clip-'+key)[0].get('d') for key in ('speed','rpm')]
mask=render('<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="660">'+
    f'<path fill="white" transform="{transform}" d="'+' '.join(paths)+'"/></svg>').getchannel('A')
assert mask.getbbox()[0]>=144 and mask.getbbox()[2]<=1776,mask.getbbox()
store('mask',mask.crop((144,80,1776,616)),144,80)
font=lambda size:ImageFont.truetype(str(here/'BarlowSemiCondensed-SemiBold.ttf'),size)
draw=ImageDraw.Draw(base)
# Real readings in the five slots. Fixed labels and inactive segments never
# travel through the socket after the initial frame.
for i,(label,unit) in enumerate([('MODE',''),('TORQUE','Nm'),('POWER','kW'),('BOOST','bar'),('COOLANT','°C')]):
    y=215+65*i
    draw.text((754,y),label,font=font(28),fill='#e5edf8')
    if unit:
        draw.text((1158,y+3),unit,font=font(24),fill='#ccd7e4',anchor='rt')
    for j in range(3):
        x=755+136*j
        draw.polygon([(x,y+37),(x+129,y+37),(x+125,y+43),(x-4,y+43)],fill='#304360')
store('face',base,scale,dx,dy)
for c in '0123456789.-+ ABCDEFGHIJKLMNOPQRSTUVWXYZ':
    f=font(30)
    im=Image.new('RGBA',(round(f.getlength(c))+4,38))
    ImageDraw.Draw(im).text((2,30),c,font=f,fill='#ffffff',anchor='ls')
    store('label'+c,im)
digits=json.loads((here/'digits.json').read_text())
digits.update({'-':{'bbox':[0,0,550,700],'d':'M20 285H530V410H20Z'}})
# Reuse the M Track letter contours for P, R, N, D, S and M.
track=json.loads((here.parent/'apps/mtrack_oem/hud/mtrack.json').read_text())
for kind,h in [('speed',66),('gear',69),('mode',40)]:
    for c,g in digits.items():
        _,_,w,vh=g['bbox']
        wpx=round(w*h/vh)
        im=render(f'<svg xmlns="http://www.w3.org/2000/svg" width="{wpx}" height="{h}" viewBox="0 0 {w} {vh}"><path d="{g["d"]}" fill="#ffffff" fill-rule="evenodd"/></svg>')
        store(kind+c,im)
    if kind=='speed':continue
    for c in 'PRNDSM':
        w0,h0,b=track[kind+c][:3]
        im=Image.frombytes('RGBA',(w0,h0),zlib.decompress(base64.b64decode(b)))
        store(kind+c,im.resize((round(w0*h/h0),h),Image.Resampling.LANCZOS))
(here.parent/'apps/mtrack_oem/hud/info.json').write_text(json.dumps(out,separators=(',',':')))
print('Mode info',mask.getbbox(),len(out))
