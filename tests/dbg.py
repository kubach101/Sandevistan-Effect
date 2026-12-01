from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(); pg.set_default_timeout(100000)
    pg.goto('http://localhost:8123/tests/analyze.html'); pg.wait_for_function('window.ready')
    print(pg.evaluate('''async()=>{
      const {probeFps,seek}=await import('../js/video.js'); const v=document.getElementById('v'); v.src='/fixtures/clip_walk.webm'; await new Promise(r=>v.onloadeddata=r);
      const c=document.createElement('canvas'); c.width=64;c.height=64; const x=c.getContext('2d',{willReadFrequently:true});
      const h=()=>{x.drawImage(v,0,0,64,64); const d=x.getImageData(0,0,64,64).data; let s=0; for(let i=0;i<d.length;i+=4) s+=d[i]*(i%97); return s|0};
      const out=[]; 
      for (const t of [0.5,2,4,5.5]) { const t0=performance.now(); await seek(v,t); out.push(['plain',t,v.currentTime,h(),Math.round(performance.now()-t0)]); }
      const f=await probeFps(v);
      for (const t of [0.5,2,4,5.5]) { const t0=performance.now(); await seek(v,t); out.push(['afterprobe',t,v.currentTime,h(),Math.round(performance.now()-t0)]); }
      return out}'''))
    b.close()
