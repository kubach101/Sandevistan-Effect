import sys, base64, os
from playwright.sync_api import sync_playwright
clips = sys.argv[1].split(','); stride = int(sys.argv[2]) if len(sys.argv) > 2 else 1
os.makedirs('tests/out/an', exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(); pg.set_default_timeout(600000)
    pg.on('pageerror', lambda e: print('ERR', e)); pg.on('console', lambda m: print('C', m.text[:80]) if 'prog' in m.text or m.type=='error' else None)
    pg.goto('http://localhost:8123/tests/analyze.html'); pg.wait_for_function('window.ready')
    for c in clips:
        r = pg.evaluate('([u,s])=>runAnalyse(u,s)', [f'/fixtures/clip_{c}.webm', stride])
        print(c, 'secs=%.1f n=%d fps=%.2f found=%.2f' % (r['secs'], r['n'], r['fps'], r['found']))
        for i, im in enumerate(r['imgs']): open(f'tests/out/an/{c}_{i}.jpg','wb').write(base64.b64decode(im.split(',')[1]))
    b.close()
