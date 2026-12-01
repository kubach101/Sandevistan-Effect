import sys, asyncio
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(); 
    for w,h,n in [(1440,900,'d'),(375,800,'m')]:
        pg = b.new_page(viewport={'width':w,'height':h}); errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type=='error' and errs.append(m.text))
        pg.goto('http://localhost:8123/index.html'); pg.wait_for_timeout(1200)
        pg.set_input_files('#file','fixtures/synthetic.webm'); pg.wait_for_timeout(1000)
        print(n, pg.inner_text('#status'), errs)
        pg.screenshot(path=f'tests/out/m1_{n}.png', full_page=True)
    b.close()
