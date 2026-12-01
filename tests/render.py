import sys, base64, os, json
from playwright.sync_api import sync_playwright
clip = sys.argv[1]; stride = int(sys.argv[2]); tag = sys.argv[3]; extra = json.loads(sys.argv[4]) if len(sys.argv) > 4 else {}
S = dict(trailLen=9, spacing=35, slow=55, green=80, palette='cyan', particles=True); S.update(extra)
os.makedirs('tests/out/r', exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(); pg.set_default_timeout(900000)
    pg.on('pageerror', lambda e: print('ERR', e))
    pg.goto('http://localhost:8123/tests/render.html'); pg.wait_for_function('window.ready')
    r = pg.evaluate('([u,s,S,f])=>run(u,s,S,f)', [f'/fixtures/clip_{clip}.webm', stride, S, [0.3, 0.45, 0.6, 0.75]])
    print(clip, 'perframe_ms', r['perFrame'], 'found', r['found'], 'n', r['n'], 'cams', r['cams'])
    for i, im in enumerate(r['imgs']): open(f'tests/out/r/{tag}_{i}.jpg', 'wb').write(base64.b64decode(im.split(',')[1]))
    b.close()
