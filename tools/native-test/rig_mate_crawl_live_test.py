"""Opens every numbered part of every pose, both ways round (scratch). args: data dir, store, project, x, y, scene w, scene h, shot name.
A pose that can't be opened ends that walk; walking back from pose 1 then reaches the poses after it."""
import json, sys, time, shutil
from playwright.sync_api import sync_playwright
S='/private/tmp/claude-501/s/377456849050/scratchpad/'; data,store,P,cx,cy,W,H,out=sys.argv[1:]; shutil.copy(S+store,S+data+'/store.json')
LAY="""()=>{const q=s=>[...document.querySelectorAll(s)].map(e=>{const r=e.getBoundingClientRect();return {t:e.textContent,x0:r.left,x1:r.right,y0:r.top,y1:r.bottom}});const h=document.querySelector('.cb-rig').getBoundingClientRect();
 return {twigs:q('.cb-rig-tag.twig'),row:q('.cb-rig-row > *'),exit:q('[data-testid=rig-exit]')[0],pills:q('.cb-rig-pills > *'),host:[h.left,h.top,h.right,h.bottom]}}"""
def hit(a,b): return min(a['x1'],b['x1'])-max(a['x0'],b['x0'])>1 and min(a['y1'],b['y1'])-max(a['y0'],b['y0'])>1
bad=[]; pairs=0
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome')
    for size in ((1700,1000),(1280,760)):
        seen=set()
        for way in ('rig-next','rig-previous'):
            page=b.new_context(viewport={'width':size[0],'height':size[1]}).new_page(); errs=[]; page.on('pageerror',lambda e:errs.append(str(e)[:300]))
            page.goto(f'http://localhost:3100/editor/{P}',wait_until='domcontentloaded',timeout=180000); page.wait_for_selector('.cb-stage-world',timeout=180000); time.sleep(10)
            w=page.evaluate("()=>{const r=document.querySelector('.cb-stage-world').getBoundingClientRect();return [r.left,r.top,r.width,r.height]}"); x,y=w[0]+float(cx)*w[2]/float(W),w[1]+float(cy)*w[3]/float(H)
            page.mouse.click(x,y); time.sleep(.6); page.mouse.click(x,y,button='right'); time.sleep(1.2); page.locator('button',has_text='Auto rig').first.click(); page.wait_for_selector('[data-testid=rig-next]',timeout=60000); time.sleep(4)
            for k in range(14):
                if not page.locator('[data-testid=rig-walk]').count(): print(size[0],'a pose could not be opened: this walk stops'); break
                title=page.locator('[data-testid=rig-walk]').inner_text().split(' · ')[0]
                if title not in seen:
                    seen.add(title); tags=page.locator('.cb-rig-tag:not(.twig):has(.cb-rig-badge)'); done=set()
                    for i in range(tags.count()):
                        t=tags.nth(i); name=t.locator('.cb-rig-name').inner_text()
                        if name in done: continue
                        t.locator('.cb-rig-badge').click(); time.sleep(.7); page.mouse.move(5,5); l=page.evaluate(LAY)
                        op=page.evaluate("()=>[...document.querySelectorAll('[aria-expanded=true]')].map(e=>e.closest('.cb-rig-tag').querySelector('.cb-rig-name').textContent)"); done|=set(op)
                        same=page.locator('text=same symbol in the Animate file').count()>0
                        foot=min(a['y0'] for a in l['row']); tw=l['twigs']; prob=[]
                        if any(hit(a,c) for k,a in enumerate(tw) for c in tw[k+1:]): prob.append('overlap')
                        off=[(a['t'],[round(a[q]) for q in ('x0','y0','x1','y1')]) for a in tw if a['x0']<l['host'][0] or a['x1']>l['host'][2] or a['y1']>foot+1 or a['y0']<l['host'][1]]
                        if off: prob.append(('off',off,'row top',round(foot),'host',[round(v) for v in l['host']]))
                        if any(hit(a,l['exit']) or any(hit(a,c) for c in l['pills']) for a in tw): prob.append('pill')
                        if len(op)>1: pairs+=1
                        print(size[0],title,op,len(tw),'SAME SYMBOL' if same else '',prob or '',flush=True)
                        if len(op)>1 or prob: page.screenshot(path=S+f"shots/mate/{out}_{size[0]}_{title.replace(' ','')}_{i}.png")
                        if prob: bad.append((size[0],title,name,prob))
                        page.locator('[aria-expanded=true]').first.click(); time.sleep(.4)
                elif way=='rig-previous' and k: break
                page.locator(f'[data-testid={way}]').click(); time.sleep(3.5)
            if errs: bad.append(('page errors',errs))
            page.close()
        print(size[0],'poses walked:',len(seen))
    b.close()
print('pairs opened:',pairs,'BAD:',bad or 'none')
