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
    (p/'data').mkdir()
    (p/'data-sport').mkdir()
    (p/'data-auto').mkdir()
    for name in ['frames','motion','info','track8','signals','startup','sport','auto']:
        subprocess.run([node,'tests/'+name+'.js'],cwd=p,check=True,timeout=30)
    subprocess.run([node,'tests/auto.js','track8'],cwd=p,check=True,timeout=30)
