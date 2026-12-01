import sys
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(); pg.set_default_timeout(900000)
    pg.goto('http://localhost:8123/tests/analyze.html'); pg.wait_for_function('window.ready')
    r = pg.evaluate('''async([u,s])=>{const {analyse}=await import('../js/analyze.js'); const v=document.getElementById('v'); const l=new Promise(r=>v.onloadeddata=r); v.src=u; await l;
      const a=await analyse(v,{stride:s,delegate:'CPU'}); return {n:a.n,cam:a.cam.filter((_,i)=>i%30==0||i==a.n-1).map(c=>c.map(x=>+x.toFixed(1))),camScale:a.camScale}}''', [f'/fixtures/clip_{sys.argv[1]}.webm', int(sys.argv[2])])
    print(r); b.close()
