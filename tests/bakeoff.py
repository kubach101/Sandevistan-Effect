import sys, base64, json, os, http.server
from playwright.sync_api import sync_playwright
clips = sys.argv[1].split(','); kinds = sys.argv[2].split(',')
os.makedirs('tests/out/bake', exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
    pg = b.new_page(); pg.on('pageerror', lambda e: print('ERR', e)); pg.on('console', lambda m: m.type=='error' and print('CONSOLE', m.text))
    pg.goto('http://localhost:8123/tests/bakeoff.html'); pg.wait_for_function('window.ready')
    for c in clips:
        for k in kinds:
            r = pg.evaluate('([u,k,t])=>runBake(u,k,t)', [f'/fixtures/clip_{c}.webm', k, [0.5,1.5,2.5,3.5,4.5,5.5]])
            print(c, k, [(x['t'], x['ms'], x['cover']) for x in r])
            for x in r:
                open(f'tests/out/bake/{c}_{k}_{x["t"]}.jpg','wb').write(base64.b64decode(x['img'].split(',')[1]))
    b.close()
