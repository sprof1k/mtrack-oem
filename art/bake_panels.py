"""Bake BC pages and Ukrainian labels once. No font or SVG engine on MGU."""
import base64, json, zlib, runpy, shutil, tempfile
from pathlib import Path
from PIL import Image, ImageFont, ImageDraw, ImageChops
import xml.etree.ElementTree as ET
import io, resvg_py

art = Path(__file__).resolve().parent
dest = art.parent / 'apps/mtrack_oem/hud'
out = {}
def save(name, im, *extra):
    encoded = base64.b64encode(zlib.compress(im.tobytes(),9)).decode()
    out[name] = [*im.size, encoded, *extra]
def part(name, im, box):
    save(name, im.crop(box), *box[:2])
def font(size):
    f = ImageFont.truetype(str(art/'RobotoCondensed.ttf'),size)
    f.set_variation_by_axes([580])
    return f
def label(im,xy,text,size,anchor='mm',color='#f6f9ff'):
    ImageDraw.Draw(im).text(xy,text,font=font(size),anchor=anchor,fill=color)
def changed(name,old,new):
    box = ImageChops.difference(old.convert('RGB'),new.convert('RGB')).getbbox()
    if box:
        print(name,box)
        part(name,new,box)
def rgba(data):
    return Image.frombytes('RGBA',tuple(data[:2]),zlib.decompress(base64.b64decode(data[2])))

# Reuse the exact transforms of the original bakers in a throwaway directory.
with tempfile.TemporaryDirectory() as tmp:
    folder=Path(tmp)/'art'
    shutil.copytree(art,folder)
    (folder.parent/'apps/mtrack_oem/hud').mkdir(parents=True)
    m=runpy.run_path(str(folder/'bake.py'))
    m['hide']('page-power')
    part('right',m['render'](m['svg']()),(1432,166,1736,458))
    m['get']('page-power').set('display','inline')
    for key,txt in [('km/h','км/год'),('bar','бар')]:
        node=m['get'](key)
        node.set('display','none')
        blank=m['render'](m['svg']())
        node.set('display','inline')
        orig=m['render'](m['svg']())
        x,y,x2,y2=ImageChops.difference(orig.convert('RGB'),blank.convert('RGB')).getbbox()
        label(blank,((x+x2)//2,(y+y2)//2),txt,25 if txt=='км/год' else 29,color='#c9c8d3' if key=='km/h' else '#fafaff')
        changed('unit'+key,orig,blank)

    for node in m['get']('page-power').iter():
        if node.text in ('Nm','kW'):node.text={'Nm':'Нм','kW':'кВт'}[node.text]
    changed('powerUnits',m['base'],m['render'](m['svg']()))
    info=runpy.run_path(str(folder/'bake_info.py'))
    for n in (39,72): info['get']('altpart_'+str(n)).set('opacity','0.21')
    for uk in (False,True):
        for alt in (False,True):
            im=info['svg']()
            pairs=[('РЕЖИМ',''),('МОМЕНТ','Нм'),('ПОТУЖН.','кВт'),('НАДДУВ','бар'),('ОХОЛОДЖ.','°C')] if uk else [('MODE',''),('TORQUE','Nm'),('POWER','kW'),('BOOST','bar'),('COOLANT','°C')]
            if alt:
                pairs=[('РЕЖИМ',''),('ПАЛЬНЕ','%'),('ЗАПАС','км'),('ОЛИВА','°C'),('ЗОВНІ','°C')] if uk else [('MODE',''),('FUEL','%'),('RANGE','km'),('OIL','°C'),('OUTSIDE','°C')]
            for i,(title,unit) in enumerate(pairs):
                y=215+65*i
                label(im,(754,y+18),title,25,'lm','#e5edf8')
                label(im,(1158,y+18),unit,24,'rm','#ccd7e4')
                for j in range(3):
                    x=755+136*j
                    ImageDraw.Draw(im).polygon([(x,y+37),(x+129,y+37),(x+125,y+43),(x-4,y+43)],fill='#304360')
            if not uk and not alt: im=info['base']
            part('center'+str(int(uk))+str(int(alt)),im,(750,210,1160,524))
    for i in [33,35]: info['get']('altpart_'+str(i)).set('display','none')
    orig=info['svg']()
    for i,(box,color) in enumerate([((313,68,400,104),'#91b5c8'),((464,360,552,395),'#00a5d6')]):
        u=orig.copy()

        label(u,((box[0]+box[2])//2,(box[1]+box[3])//2),'км/год',24,color=color)
        part('infoUnit'+str(i),u,box)

    import gc
    del info,m
    gc.collect()

pages=json.loads((dest/'track8.json').read_text())
for name in ('trip','engine','setup','track'):
    original=rgba(pages[name])
    root=ET.parse(art/'track8'/(name+'.svg')).getroot()
    for el in root.iter():
        text={'Since activation':'Від запуску панелі','TRACK':'ТРЕК','km/h':'км/год','bar':'бар'}.get(el.text)
        if not text:continue
        prev=el.text
        el.text=''
        im=Image.open(io.BytesIO(resvg_py.svg_to_bytes(svg_string=ET.tostring(root,encoding='unicode')))).convert('RGBA')
        el.text=prev
        x=round(960+1.93*(float(el.get('x'))-512))
        y=round(637+1.93*(float(el.get('y'))-725))
        label(im,(x,y),text,34 if name=='trip' and prev!='km/h' else 25,'ms' if el.get('text-anchor')=='middle' else 'ls',el.get('fill'))
        if prev!='km/h' or name=='trip':changed('uk'+('speed' if prev=='km/h' else name),original,im)
    part('left'+name,original,(128,140,684,594))
    if name in ('trip','track'):
        part('wide'+name,original,(52,108,1008,635))
        part('side'+name,original,(1470,420,1740,624))

for ch in 'АБВГҐДЕЄЖЗИІЇЙКЛМНОПРСТУФХЦЧШЩЬЮЯкмгодбарт':
    f=font(26)
    advance=round(f.getlength(ch))
    im=Image.new('RGBA',(advance+4,38))
    label(im,(2,30),ch,26,'ls')
    save('label'+ch,im,advance)
for ch in 'км':
    advance=round(font(32).getlength(ch))
    im=Image.new('RGBA',(advance+6,56))
    label(im,(3,42),ch,32,'ls','#cfccd5')
    save('stripUnit'+ch,im,advance)
for ch in '0123456789.-%°C kmкм':
    advance=round(font(35).getlength(ch))
    im=Image.new('RGBA',(advance+4,44))
    label(im,(2,33),ch,35,'ls')
    save('bc'+ch,im,advance)
for i,txt in enumerate(['Fuel','Range','Oil','Coolant','Пальне','Запас ходу','Олива','Охол. рідина']):
    im=Image.new('RGBA',(220,36))
    label(im,(110,18),txt,28,color='#c7cbd8')
    save('title'+str(i),im)
(dest/'panels.json').write_text(json.dumps(out,separators=(',',':')))
