"""Build in a disposable directory and run the mocked HMI. No installed SDK or vehicle needed."""
import json, os, shutil, subprocess, sys, tarfile, tempfile
from pathlib import Path
root=Path(__file__).resolve().parents[1]
node=os.environ.get('TEST_NODE','node')
with tempfile.TemporaryDirectory(dir=os.environ.get('TEST_TMP')) as tmp:
    p=Path(tmp)
    for name in ['apps','kit','tests']:
        shutil.copytree(root/name,p/name,ignore=shutil.ignore_patterns('__pycache__'))
    spec=json.loads((root/'mgu-repo.json').read_text())
    ids=list(p.glob(spec['apps']['path']+'/app.json'))
    assert len(ids)==1
    app=json.loads(ids[0].read_text())
    assert app['id']=='mtrack_oem' and app['autostart']
    sdk=p/'oap-sdk'
    sdk.mkdir()
    (sdk/'index.js').write_text("throw Error('Test only - no SDK');")
    (sdk/'package.json').write_text('{"name":"oap-sdk","version":"0.0.0"}')
    build=spec['apps']['build']
    subprocess.run([sys.executable,build['python'],app['id']],cwd=p,check=True)
    with tarfile.open(p/build['output'].format(**app)) as f:
        files=f.getnames()
        assert 'package/javascript/hud.pack' in files
        assert not any('cluster_themes' in k or '/layouts/' in k or '/sim.js' in k for k in files)
        pkg=json.load(f.extractfile('package/package.json'))
        assert pkg['name']==app['id'] and pkg['mguAppStartType']=='autostart'
        prefix='package/rhmiData/variantGroups/Common/texts/'
        en,uk,de=[json.load(f.extractfile(prefix+tag+'.json')) for tag in ('en_GB','uk_UA','de_DE')]
        assert en==de and en.keys()==uk.keys() and len(uk)<=1024
        assert uk==json.loads((p/'dist/mtrack_oem/rhmiData/strings/uk_UA.json').read_bytes())
        layout=json.load(f.extractfile('package/rhmiData/uiDescriptions/ID7/uiDescription.json'))
        cells={c['name']:c for v in layout['containers'].values() for c in v['components'].values()}
        def label(cell):
            assert cell['type']=='StringId'
            return uk[cell['value']]
        assert label(cells['START']['rows'][0]['Text'])=='Увімкнути панель'
        for item in app['settings']:
            control=cells['SET_'+item['key'].upper()]
            header=control['cells']['HeaderText']
            assert en[header['value']]==item['label'] and label(header)!=item['label']
            rows=[label(row['ItemText']) for row in control['rows']]
            if item['key']=='startup':
                assert item['default']=='off'
                assert [k for k,_ in item['options']]==['off','follow','always']
                assert rows==['Вимкнено','Автоматично у SPORT / SPORT+','Завжди']
                assert en[control['rows'][2]['ItemText']['value']]=='Always'
            if item['key']=='clusterLanguage': assert rows==['Англійська','Українська']
            if item['key']=='bcButton': assert rows==['Перемикати показники','Вимкнено']
            if item['key']=='tripCar':
                assert rows==['G12 LCI M Sport · Антихром','G20 M Sport','G30 LCI M Sport','Стандартне авто','X5 G05 M Sport']
            if item['key']=='tankLitres': assert '65 л' in rows
            if item['key']=='redline': assert '7000 об/хв' in rows
        print('UK and EN native menus, dropdowns, units and language fallback passed.')
    (p/'data').mkdir()
    (p/'data-sport').mkdir()
    (p/'data-auto').mkdir()
    for name in ['notices','garage','panels','frames','motion','info','track8','signals','startup','sport','auto']:
        subprocess.run([node,'tests/'+name+'.js'],cwd=p,check=True,timeout=30)
    subprocess.run([node,'tests/auto.js','track8'],cwd=p,check=True,timeout=30)
    for layout in ['track','info','track8']:
        subprocess.run([node,'tests/auto.js',layout,'always'],cwd=p,check=True,timeout=15)
    subprocess.run([node,'tests/auto.js','track','cancel'],cwd=p,check=True,timeout=15)
