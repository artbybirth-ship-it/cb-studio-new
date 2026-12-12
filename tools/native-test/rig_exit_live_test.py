"""Auto rig: Exit button, character centred and fitted on the canvas while rigging, back to its own place, size and view after (scratch, 3100)."""
import json, time, io, sys
from playwright.sync_api import sync_playwright
from PIL import Image, ImageChops
S='/private/tmp/claude-501/s/377456849050/scratchpad/'; OUT=S+'shots/rig/'; P='565f7ceb-1834-418b-b75f-c502f14786ed'
DR=json.load(open(S+'drawn/ids.json'))[0]
failed=[]
def check(n,ok,d=""):
    print(("PASS " if ok else "FAIL ")+n,d,flush=True)
    if not ok: failed.append(n)
def objs(pid):
    s=json.load(open(S+'data3/store.json')); q=[q for q in s['projects'] if q['id']==pid][0]
    return {o['id']:{k:o.get(k) for k in('x','y','scale','rotation','flipX','opacity')} for sc in q['scenes'] for o in sc['editor_data']['objects']}
WORLD="()=>{const r=document.querySelector('.cb-stage-world').getBoundingClientRect();return [r.left,r.top,r.width,r.height]}"
INK="""(sel)=>{const c=document.querySelector(sel),r=c.getBoundingClientRect(),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let l=1e9,t=1e9,R=-1,b=-1;
 for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++)if(d[(y*c.width+x)*4+3]>20){if(x<l)l=x;if(x>R)R=x;if(y<t)t=y;if(y>b)b=y}
 const k=r.width/c.width;return R<0?null:[r.left+l*k,r.top+t*k,(R-l)*k,(b-t)*k]}"""
VIEW="()=>JSON.parse(document.querySelector('[data-testid=native-editor]').dataset.view).m"
def centred(page,sel,name):
    w=page.evaluate(WORLD); i=page.evaluate(INK,sel)
    dx=(i[0]+i[2]/2-w[0]-w[2]/2)/w[2]; dy=(i[1]+i[3]/2-w[1]-w[3]/2)/w[3]; fill=max(i[2]/w[2],i[3]/w[3])
    check(name,abs(dx)<.012 and abs(dy)<.012 and .81<fill<.87,f"off {dx:.3f},{dy:.3f} of the canvas, fills {fill:.2f}")
def shot(page,clip=None):
    page.mouse.move(5,5); time.sleep(.6); return Image.open(io.BytesIO(page.screenshot(clip=clip))).convert('RGB')
def differ(a,b):
    d=ImageChops.difference(a,b).convert('L').point(lambda v:255 if v>24 else 0); return sum(1 for v in d.getdata() if v)
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome'); ctx=b.new_context(viewport={'width':1700,'height':1000}); page=ctx.new_page(); errs=[]
    page.on('pageerror',lambda e:errs.append(str(e)[:300]))
    def open_(pid):
        page.goto(f'http://localhost:3100/editor/{pid}',wait_until='domcontentloaded',timeout=180000); page.wait_for_selector('.cb-stage-world',timeout=180000); time.sleep(9)
    def at(x,y): w=page.evaluate(WORLD); return w[0]+x*w[2]/1920,w[1]+y*w[3]/1080
    def rig(x,y):
        page.mouse.click(*at(x,y)); time.sleep(.6); page.mouse.click(*at(x,y),button='right'); time.sleep(1.2)
        page.locator('button',has_text='Auto rig').first.click(); page.wait_for_selector('.cb-rig-pills',timeout=60000); time.sleep(3.5)
    open_(P); before=objs(P)
    # a zoomed and moved view
    for _ in range(3): page.mouse.move(*at(1300,600)); page.mouse.wheel(0,-120); time.sleep(.3)
    time.sleep(1); w0=page.evaluate(WORLD); host=page.evaluate("()=>{const r=document.querySelector('.studio-stage-host').getBoundingClientRect();return {x:r.left,y:r.top,width:r.width,height:r.height}}")
    shot(page).save(OUT+'0_before.png')
    # into the pose first (double click), to compare the same screen before and after
    page.mouse.dblclick(*at(1500,700)); page.wait_for_selector('[data-testid=native-editor]',timeout=60000); time.sleep(4)
    m0=page.evaluate(VIEW); a=shot(page,host); w1=page.evaluate(WORLD)
    page.mouse.click(*at(1500,700),button='right'); time.sleep(1); page.locator('button',has_text='Auto rig').first.click(); page.wait_for_selector('.cb-rig-pills'); time.sleep(3)
    page.screenshot(path=OUT+'1_rig_rotated.png')
    centred(page,'[data-testid=stage]','turned, flipped, small character: centred and fitted'); m=page.evaluate(VIEW); check('shown upright',abs(m[1])<1e-6 and abs(m[2])<1e-6 and m[0]>0)
    ex=page.locator('[data-testid=rig-exit]'); check('Exit button there',ex.count()==1 and ex.inner_text().strip()=='Exit')
    # a part opened: the pose stays put
    page.locator('.cb-rig-tag',has_text='Head').locator('.cb-rig-badge').dblclick(); time.sleep(1.5); page.screenshot(path=OUT+'2_head.png')
    check('inside the head',page.locator('.cb-rig-level').count()==1)
    ex.click(); time.sleep(2)
    check('Exit leaves rigging mode',page.locator('.cb-rig').count()==0)
    m2=page.evaluate(VIEW); check('back to its own place, size, turn and flip',max(abs(x-y) for x,y in zip(m0,m2))<.6,[round(v,2) for v in m2])
    w2=page.evaluate(WORLD); check('canvas view (zoom and place) back',max(abs(x-y) for x,y in zip(w1,w2))<1,(w1,w2))
    c=shot(page,host); c.save(OUT+'3_after.png'); check('the screen is the same as before',differ(a,c)<120,differ(a,c))
    # Esc from the pose, then Esc leaves rigging too
    page.keyboard.press('Escape'); time.sleep(1.5)
    rig(890,420); page.screenshot(path=OUT+'4_rig_first.png'); centred(page,'[data-testid=stage]','other character: centred and fitted')
    page.mouse.click(*at(960,540)); time.sleep(.5); check('a click on the centred character picks a part',page.locator('.cb-rig-tag input').count()==1); page.keyboard.press('Escape'); time.sleep(.4)
    page.mouse.move(*at(960,540)); page.mouse.wheel(0,-120); time.sleep(1); centred(page,'[data-testid=stage]','still centred on the canvas when zoomed')
    page.keyboard.press('Escape'); time.sleep(1.5); check('Esc leaves as well',page.locator('.cb-rig').count()==0)
    w3=page.evaluate(WORLD); check('view back after Esc',max(abs(x-y) for x,y in zip(w0,w3))<1,w3)
    page.keyboard.press('Escape'); time.sleep(3); check('nothing saved on the characters',objs(P)==before)
    # drawn character
    open_(DR); d0=objs(DR); x0,y0=at(700,140); x1,y1=at(1230,930)
    page.mouse.move(x0,y0); page.mouse.down(); page.mouse.move((x0+x1)/2,(y0+y1)/2,steps=5); page.mouse.move(x1,y1,steps=5); page.mouse.up(); time.sleep(1)
    for _ in range(2): page.mouse.move(*at(1700,200)); page.mouse.wheel(0,120); time.sleep(.3)
    time.sleep(1); wd=page.evaluate(WORLD); da=shot(page,host)
    page.mouse.click(*at(960,430),button='right'); time.sleep(1); page.locator('.cb-shape-menu button',has_text='Auto rig').click(); page.wait_for_selector('[data-testid=drawn-rig]'); time.sleep(2.5)
    page.screenshot(path=OUT+'5_drawn.png'); centred(page,'[data-testid=drawn-rig] > canvas','drawn character: centred and fitted')
    page.mouse.click(*at(960,400)); time.sleep(.5); check('click picks a drawn part',page.locator('.cb-rig-tag input').count()==1); page.keyboard.press('Escape'); time.sleep(.4)
    page.locator('[data-testid=rig-exit]').click(); time.sleep(2)
    check('drawn: Exit leaves',page.locator('.cb-rig').count()==0); we=page.evaluate(WORLD); check('drawn: view back',max(abs(x-y) for x,y in zip(wd,we))<1)
    dc=shot(page,host); check('drawn: same screen as before',differ(da,dc)<400,differ(da,dc)); time.sleep(2); d1=objs(DR)
    check('drawn: places, sizes, opacity unchanged',d0==d1); check('no page errors',not errs,errs[:3]); b.close()
print('FAILED:',failed or 'none')
