"""Auto rig: a part's inner symbols open as a branch beside it (scratch, port 3100)."""
import json, time
from playwright.sync_api import sync_playwright
S='/private/tmp/claude-501/s/377456849050/scratchpad/'; OUT=S+'shots/branch/'; P='565f7ceb-1834-418b-b75f-c502f14786ed'
failed=[]
def check(n,ok,d=""):
    print(("PASS " if ok else "FAIL ")+n,d,flush=True)
    if not ok: failed.append(n)
def names(no=1):
    for pk in json.load(open(S+'data3/store.json'))['characterPackages']:
        for c in (pk.get('manifest') or pk).get('characters',[]):
            if c['name']=='Sardar SR' and c.get('rig'):
                for p in c['rig']['poses'].values():
                    if p['no']==no: return {f'{s}|{k}':v for s,x in p['names'].items() for k,v in x.items()}
RING="""()=>{const c=document.querySelector('[data-testid=rig-outline]'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let y=0,b=0,x0=1e9,x1=-1,y0=1e9,y1=-1;for(let i=0;i<d.length;i+=4)if(d[i+3]>150){if(d[i+2]>200&&d[i]<90)b++;else if(d[i]>200&&d[i+1]>200&&d[i+2]<60)y++;else continue;const p=i/4,x=p%c.width,q=(p/c.width)|0;if(x<x0)x0=x;if(x>x1)x1=x;if(q<y0)y0=q;if(q>y1)y1=q}
 const r=c.getBoundingClientRect(),k=r.width/c.width;return {yellow:y,blue:b,cx:r.left+(x0+x1)/2*k,cy:r.top+(y0+y1)/2*k}}"""
LAY="""()=>{const q=s=>[...document.querySelectorAll(s)].map(e=>{const r=e.getBoundingClientRect();return {t:e.textContent,x0:r.left,x1:r.right,y0:r.top,y1:r.bottom}});const h=document.querySelector('.cb-rig').getBoundingClientRect();
 return {twigs:q('.cb-rig-tag.twig'),main:q('.cb-rig-tag:not(.twig)'),under:document.querySelectorAll('.cb-rig-tag.under').length,black:document.querySelectorAll('[data-rig-line][stroke="#000"]').length,lines:document.querySelectorAll('[data-rig-line]').length,host:[h.left,h.top,h.right,h.bottom]}}"""
def hit(a,b): return min(a['x1'],b['x1'])-max(a['x0'],b['x0'])>1 and min(a['y1'],b['y1'])-max(a['y0'],b['y0'])>1
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome')
    for size in ((1700,1000),(1280,760)):
        big=size[0]==1700; tag=f'{size[0]}'
        page=b.new_context(viewport={'width':size[0],'height':size[1]},device_scale_factor=2).new_page(); errs=[]; page.on('pageerror',lambda e:errs.append(str(e)[:300]))
        page.goto(f'http://localhost:3100/editor/{P}',wait_until='domcontentloaded',timeout=180000); page.wait_for_selector('.cb-stage-world',timeout=180000); time.sleep(9)
        w=page.evaluate("()=>{const r=document.querySelector('.cb-stage-world').getBoundingClientRect();return [r.left,r.top,r.width,r.height]}"); x,y=w[0]+890*w[2]/1920,w[1]+420*w[3]/1080
        page.mouse.click(x,y); time.sleep(.6); page.mouse.click(x,y,button='right'); time.sleep(1.2); page.locator('button',has_text='Auto rig').first.click(); page.wait_for_selector('[data-testid=rig-next]',timeout=60000); time.sleep(5)
        part=lambda t: page.locator('.cb-rig-tag:not(.twig)',has_text=t)
        bad=page.evaluate("()=>[...document.querySelectorAll('.cb-rig-tag:not(.twig)')].filter(t=>t.querySelector('.cb-rig-badge')).map(t=>{const a=t.getBoundingClientRect(),b=t.querySelector('.cb-rig-badge').getBoundingClientRect();return [t.textContent,t.classList.contains('l')?Math.abs(b.left-a.left)<3:Math.abs(b.right-a.right)<3]})")
        check(tag+' numbers on the outer corner',all(v for _,v in bad),bad)
        for name in ('Head','Torso'):
            part(name).locator('.cb-rig-badge').click(); time.sleep(1.2); page.mouse.move(5,5); time.sleep(.3)
            l=page.evaluate(LAY); page.screenshot(path=OUT+f'{tag}_{name}.png')
            n=int(part(name).locator('.cb-rig-badge').inner_text())
            check(f'{tag} {name}: branch of {n}, all lines grey, whole pose still shown',len(l['twigs'])==n==l['lines'] and l['black']==0 and page.locator('.cb-rig-level').count()==0,(len(l['twigs']),l['lines'],l['under']))
            check(f'{tag} {name}: no box over another, all on the canvas',not any(hit(a,c) for i,a in enumerate(l['twigs']) for c in l['twigs'][i+1:]) and all(a['x0']>=l['host'][0] and a['x1']<=l['host'][2] and a['y1']<=l['host'][3] for a in l['twigs']) and (l['under']>0 or not any(hit(a,c) for a in l['twigs'] for c in l['main'])))
        check(tag+' one branch at a time',page.locator('[aria-expanded=true]').count()==1)
        part('Head').locator('.cb-rig-badge').click(); time.sleep(1)
        eye=page.locator('.cb-rig-tag.twig',has_text='Left Eyebrow' if big else 'Left Brow'); eye.locator('.cb-rig-name').click(); time.sleep(.8)
        r=page.evaluate(RING); l=page.evaluate(LAY); sel=page.evaluate("()=>getSelection().toString()||(e=>e.value.slice(e.selectionStart,e.selectionEnd))(document.activeElement)"); page.screenshot(path=OUT+f'{tag}_selected.png')
        check(tag+' selected: blue outline on the character, one black line, text ready to type over',r['blue']>50 and r['yellow']==0 and l['black']==1 and sel==('Left Eyebrow' if big else 'Left Brow'),(r,sel))
        if big:
            before=names(); page.keyboard.type('Left Brow'); page.keyboard.press('Enter'); time.sleep(4); after=names()
            ch={k:v for k,v in after.items() if before.get(k)!=v}; check('typed name saved, the other side too',sorted(ch.values())==['Left Brow','Right Brow'],ch)
            page.mouse.click(r['cx'],r['cy']); time.sleep(.8); v=page.locator('.cb-rig-tag.twig input').count(); check('a click on that symbol on the character picks its box',v==1 and page.locator('.cb-rig-tag.twig input').input_value()=='Left Brow'); page.keyboard.press('Escape'); time.sleep(.4)
            part('Left Wrist').locator('.cb-rig-name').click(); time.sleep(.6); r=page.evaluate(RING); check('a main part is still yellow',r['yellow']>50 and r['blue']==0,r); page.keyboard.press('Escape'); time.sleep(.4)
        else: page.keyboard.press('Escape'); time.sleep(.4)
        page.keyboard.press('Escape'); time.sleep(.8); check(tag+' Esc closes the branch, rigging stays',page.locator('.cb-rig-tag.twig').count()==0 and page.locator('.cb-rig').count()==1)
        part('Head').locator('.cb-rig-badge').dblclick(); time.sleep(1.5); check(tag+' double-click goes inside',page.locator('.cb-rig-level').count()==1 and page.locator('.cb-rig-tag.twig').count()==0)
        page.keyboard.press('Escape'); time.sleep(1); check(tag+' Esc back to the pose',page.locator('.cb-rig-level').count()==0 and page.locator('.cb-rig').count()==1)
        page.locator('[data-testid=rig-exit]').click(); time.sleep(1.5); check(tag+' no page errors',not errs,errs); page.close()
    b.close()
print('FAILED:',failed or 'none')
