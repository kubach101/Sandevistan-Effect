import sys, time, os
from playwright.sync_api import sync_playwright
ext = os.environ.get('EXT','webm'); browser = os.environ.get('BROWSER','chromium'); cpu = '?cpu' if os.environ.get('GPU') is None else ''
clip = sys.argv[1]; precision = sys.argv[2] if len(sys.argv) > 2 else 'fast'; tag = sys.argv[3] if len(sys.argv) > 3 else clip
os.makedirs('tests/out/e2e', exist_ok=True)
with sync_playwright() as p:
    b = getattr(p, browser).launch(); pg = b.new_page(accept_downloads=True, viewport={'width':1440,'height':900}); pg.set_default_timeout(1500000)
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.goto('http://localhost:8123/index.html'+cpu); pg.wait_for_timeout(500)
    pg.set_input_files('#file', f'fixtures/clip_{clip}.{ext}'); pg.wait_for_function("document.getElementById('analyse').disabled===false")
    pg.select_option('#precision', precision)
    t = time.time(); pg.click('#analyse'); pg.wait_for_function("document.getElementById('export').disabled===false"); print('analysis s', round(time.time()-t,1), '|', pg.inner_text('#status'))
    pg.wait_for_timeout(1500); pg.locator('#stage').screenshot(path=f'tests/out/e2e/{tag}_frame0.png')
    pg.evaluate("document.getElementById('seek').value=600; document.getElementById('seek').dispatchEvent(new Event('input'))"); pg.wait_for_timeout(8000)
    pg.locator('#stage').screenshot(path=f'tests/out/e2e/{tag}_seek.png')
    t = time.time()
    with pg.expect_download() as d: pg.click('#export')
    d.value.save_as(f'tests/out/e2e/{tag}_{browser}.webm'); print('export s', round(time.time()-t,1), '|', pg.inner_text('#status'))
    print('errors', errs[:5]); b.close()
