"""Generate artwork for the Bimmer Lab software-image widget, not a web view."""
from pathlib import Path
import json,re,base64,zlib,io,sys,copy
import xml.etree.ElementTree as ET
from PIL import Image
import resvg_py
here=Path(__file__).resolve().parent
ET.register_namespace('', 'http://www.w3.org/2000/svg')
ET.register_namespace('xlink','http://www.w3.org/1999/xlink')
def enc(im):
 return [*im.size,base64.b64encode(zlib.compress(im.tobytes(),9)).decode()]
def render(text):
 return Image.open(io.BytesIO(resvg_py.svg_to_bytes(svg_string=text))).convert('RGBA')
def glyph(d,w,h,fill='#f3f2ee',vw=None,vh=None):
 return enc(render(f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {vw or w} {vh or h}"><path d="{d}" fill="{fill}" fill-rule="evenodd"/></svg>'))
out={}
r=ET.parse(here/'face.svg').getroot()
def get(k):
 return r.find(f'.//*[@id="{k}"]')
def svg():
 return ET.tostring(r,encoding='unicode')
def hide(*keys):
 for k in keys:
  e=get(k)
  assert e is not None,k
  e.set("display","none")
# Scale the SVG once at build time. Old panel point (980, 0) maps to (960, -54).
# Keep all crop origins next to their sprites for the Node renderer.
zoom=1.15
dx,dy=960-980*zoom,-54
unit=zoom*1920/2250
def px(x,y):
 return (round(x*unit+dx),round((y-458.4375)*unit+dy)+50)
def sprite(img,box,offset=0):
 x,y,right,bottom=box
 crop=(int(x*zoom+dx),int(y*zoom+dy)+offset,round(right*zoom+dx),round(bottom*zoom+dy)+offset)
 return enc(img.crop(crop))+list(crop[:2])
r.set('viewBox',f'{-dx/unit} {458.4375-dy/unit} {1920/unit} {660/unit}')
r.set('height','660')
# G12: extend the long blades from the upper tick downwards. Move the
# markings individually so that their letterforms stay undistorted.
# Mirror around x=1156 in the SVG, then centre on the physical 960px axis.
dial=get('Дуги-тахометра')
dial.set('transform',f'translate({(960-dx)/unit-1156} 0)')
for node in dial:
 key=node.get('id','')
 if key.startswith('Тахометр'):
  node.set('transform','translate(0 571) scale(1 1.10) translate(0 -571)')
 else:
  centre={'8':594,'6':697,'4':822,'2':962,'0':1083}.get(key[0],1082)
  node.set('transform',f"translate({node.get('data-inset','0')} {(centre-571)*.10})")
# The small gauges sit just above the native clock and temperature.
for key in ['Паливо-та-зовнішні-індикатори','Температура-оливи-та-стабілізація']:
 get(key).set('transform',f'translate(0 {50/unit})')
# The central group in the source was 20 px right of the composition centre.
get('Центр-·-M8,-передача-і-швидкість').set('transform','translate(-23.4375 0)')
# Keep a gap after three full-width digits without shifting the speed readout.
get('km/h').set('transform','translate(24 0)')
hide("Нижній-ряд-·-запас-ходу,-час-і-режими","Зелені-індикатори-·-ближнє-світло-й-габарити","DSC-·-контроль-стабілізації","OFF","Знак-LIMIT","LIMIT","shift-bars","driveD","dynamic-speed","dynamic-gear","zeroGlyph","parkGlyph","shift-lights","m-logo")
hide(*['Vector_'+str(i) for i in [17,18,19,20,21,142,143,145,147,165,168,169]])
for k in ['torque','kw','boost']:
 hide('pin-'+k,'meter-'+k)
hide('rpm-head-left','rpm-fill-left')
# Retain some daylight lift over the M8 reference without washing out the rim.
for index in (13,19):
 for stop,colour in zip(get(f'paint{index}_linear_20_1744'),('#101012','#19191b','#121214','#060608')):
  stop.set('stop-color',colour)
# Match the reference's local rim contrast against the lighter side panels.
# Retain the original 1.65 unit stroke, offsets and transparent inboard end.
for index in (14,20):
 for stop,colour in zip(get(f'paint{index}_linear_20_1744'),('#2e2d30','#3e3d40','#2e2d2f','#242426')):
  stop.set('stop-color',colour)
# Keep BMW M's vector silhouettes. The silver reflection is baked only once.
ns='{http://www.w3.org/2000/svg}'
defs=ET.SubElement(r,ns+'defs')
for i,path in enumerate(get('m-logo')):
 grad=ET.SubElement(defs,ns+'linearGradient',id='metal'+str(i),x1='0%',x2='3%',y1='0%',y2='100%')
 shades=[
  ['#595959','#aaa9a6','#fffef5','#faf9f5','#939393','#b6b4af','#e6e3dc'],
  ['#1979b3','#43baff','#77d7ff','#50b8fc','#0066b1','#0886d6','#61c0ff'],
  ['#172666','#365ab0','#7293ec','#3954b3','#172466','#233c98','#4a6aca'],
  ['#9e0e19','#ff4231','#ff7b67','#ff3b2a','#ba1018','#ea2318','#ff5947']][i]
 for y,shade in zip((0,.17,.36,.46,.59,.92,1),shades):
  ET.SubElement(grad,ns+'stop',{'offset':str(y),'stop-color':shade})
 path.set('fill',f'url(#metal{i})')
base=render(svg())
# Reuse the two OEM-style fuel gradients and the lower oil gradient.
# Extend oil above 100 C along the inside of its outer contour.
fuelTop,fuelBottom,oil=[get('Vector_'+str(i)) for i in (142,143,165)]
originalOil=oil.attrib.copy()
oil.set('d','M1994 1030L2033 1042C2023.33 1061.67 2011 1079 1995 1093C1987.67 1099.67 1978.33 1103 1967 1103H1935L1906 1094L1924 1055Z')
high=copy.deepcopy(oil)
high.attrib.update(id='oil-high',d='M1994 1030L2033 1042C2044 1020 2054 997 2059 979C2063 960 2056 945 2045 934L1981 925L1960 1020Z',fill='url(#oilShade)')
gradient=copy.deepcopy(get('paint53_linear_20_1744'))
gradient.attrib.update(id='oilShade',x1='2048',y1='1006',x2='1985',y2='987')
parents={child:parent for parent in r.iter() for child in parent}
parents[get('paint53_linear_20_1744')].append(gradient)
parent=parents[oil]
parent.insert(list(parent).index(oil)+1,high)
parts=(fuelTop,fuelBottom,oil,high)
for item in parts:item.set('display','inline')
# Clip both inner rims against the same angled tip as the fill, including
# the part above the printed 100 C graduation.
oilRim=get('Vector_168')
oilRim.set('d','M2045 934C2056 945 2063 960 2059 979C2054 997 2044 1020 2033 1042'+oilRim.get('d')[len('M2033 1042'):])
rims=(get('Vector_145'),oilRim)
for rim in rims:rim.set('display','inline')
litSides=render(svg())
# A second pass stores coverage for the moving red tip underneath the printed ticks and labels.
from PIL import ImageChops
for item in parts:item.set('fill','white')
for rim in rims:rim.set('stroke','white')
whiteSides=render(svg())
for item in parts:item.set('fill','black')
for rim in rims:rim.set('stroke','black')
blackSides=render(svg())
for rim in rims:rim.set('display','none')
# Keep enough contrast for the numerals even when the moving edge crosses them.
from PIL import ImageDraw,ImageFilter
guard=Image.new('L',base.size,255)
draw=ImageDraw.Draw(guard)
for x,y,x2,y2 in [(275,935,290,958),(289,1013,342,1038),(358,1073,380,1096),
                  (1981,948,2040,971),(1963,1012,2020,1035),(1923,1067,1966,1090)]:
 draw.rectangle([px(x-2,y-1),px(x2+2,y2+1)],fill=5)
guard=guard.filter(ImageFilter.GaussianBlur(3.2*zoom))
coverage=ImageChops.subtract(whiteSides.convert('L'),blackSides.convert('L'))
litSides=Image.composite(litSides,base,guard)
litSides.putalpha(ImageChops.multiply(coverage,guard))
out['fuelArc']=sprite(litSides,(200,398,352,560),50)
out['oilArc']=sprite(litSides,(1620,394,1770,560),50)
for item in parts:item.set('display','none')
oil.attrib.update(originalOil)
parent.remove(high)

# Original art with both illuminated blade interiors white. The difference
# isolates the active pixels below the silver outlines, ticks and numerals.
get('rpm-fill-left').attrib.update(display='inline',y='573',height='520',fill='white')
lit=render(svg())
hide('rpm-fill-left')
from PIL import ImageChops
mask=ImageChops.subtract(lit.convert('L'),base.convert('L'))
maskBox=(470,48,1450,624)
assert mask.crop(maskBox).getbbox() and mask.getbbox()[3]<=maskBox[3]
out['mask']=enc(mask.crop(maskBox))+list(maskBox[:2])
out['face']=enc(base)+[zoom,dx,dy]
# Keep each indicator on the same optical centre as the logo.
for stage in range(8):
 if not stage:
  node=get('m-logo')
 else:
  node=get('shift-lights')
  for i in range(7):
   get(f'pair-{i}').attrib.update(fill='#ff1421' if stage==7 else '#ffb411' if i<stage else '#0d0c11',stroke='#df0b19' if stage==7 else '#ed9410' if i<stage else '#73101e' if i==6 else '#413a46')
  get('shift-center').attrib.update(fill='#ff1421' if stage==7 else '#09060a',stroke='#ff2430' if stage==7 else '#771021')
 node.attrib.update(display='inline',visibility='visible')
 out['shift'+str(stage)]=sprite(render(svg()),(778,76,1182,203))
 node.set('display','none')
# Scale the exact paths from our working SVG demo, not system fonts.
paths=json.loads((here/'digits.json').read_text())
paths.update({'-':{'bbox':[0,0,550,700],'d':'M20 285H530V410H20Z'},
 'P':{'bbox':[0,0,890,700],'d':'M0 4Q810 -9 872 64Q890 80 890 104V365Q890 448 249 448V700H0ZM235 130V330H647V141Q560 130 235 130Z'},
 'D':{'bbox':[0,0,802,700],'d':'M0 0H620Q802 0 802 119V581Q802 700 620 700H0ZM175 128V572H590Q630 572 630 537V162Q630 128 590 128Z'},
 'N':{'bbox':[0,0,890,700],'d':'M0 0H217L670 442V0H890V700H680L220 267V700H0Z'},
 'R':{'bbox':[0,0,890,700],'d':'M0 0H733Q865 0 865 90V330Q865 420 685 420L890 700H648L427 420H219V700H0ZM219 127V294H650V127Z'},
 'S':{'bbox':[0,0,810,700],'d':'M789 51V185Q683 138 418 138Q204 138 204 193V215Q204 248 277 256L626 295Q801 315 801 445V531Q801 700 393 700Q115 700 12 648V505Q146 561 396 561Q597 561 597 513V486Q597 450 521 441L174 402Q9 381 9 257V176Q9 0 415 0Q666 0 789 51Z'},
 'M':{'bbox':[0,0,1020,700],'d':'M0 0H228L510 400L792 0H1020V700H815V275L570 650H450L205 275V700H0Z'}})
for k,g in paths.items():
 _,_,w,h=g['bbox']
 for key,sz,col in [('gear',81,'#f8f7f4'),('speed',53,'#f8f7f4'),('mode',51,'#9d9c9e')]:
  sz=round(sz*zoom)
  out[key+k]=glyph(g['d'],round(sz*w/h),sz,col,w,h)
# Fixed-baseline glyphs for the lower strip. The car needs no font library.
from PIL import ImageFont
for name,points,chars,colour in [
 ('stripNum',49,'0123456789.:+-','#f8f7f4'),
 ('stripUnit',33,'km°C','#cfccd5'),
 ('stripMode',32,'ABCDEFGHIJKLMNOPQRSTUVWXYZ+ ','#f5f3fc')]:
 font=ImageFont.truetype(str(here/'BarlowSemiCondensed-SemiBold.ttf'),points)
 for c in chars:
  advance=round(font.getlength(c))
  tile=Image.new('RGBA',(advance+6,56))
  ImageDraw.Draw(tile).text((3,42),c,font=font,anchor='ls',fill=colour)
  out[name+c]=enc(tile)+[advance]
out['pump']=enc(render("""<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40">
 <path fill="#f7f6ff" fill-rule="evenodd" d="M2 35h2V6q0-3 3-3h13q3 0 3 3v29h2v3H2ZM7 7v11h13V7Z"/>
 <path fill="none" stroke="#f7f6ff" stroke-width="3" d="M22 21h2q3 0 3 4v7q0 3 3 3t3-3V14l-6-7"/>
 <path fill="#f7f6ff" d="M29 11h4v7h-4Z"/></svg>"""))
(here.parent/'apps/mtrack_oem/hud/mtrack.json').write_text(json.dumps(out,separators=(',',':')))
base.save(here/'base-check.png')
print('mask',mask.getbbox(),'sprites',len(out))
