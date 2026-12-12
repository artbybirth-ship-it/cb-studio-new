"""Eraser (E) inside an open character: live, one undo step, only the picked part, saved (scratch copy, 3200)."""
import json, time, io
from playwright.sync_api import sync_playwright
from PIL import Image, ImageChops
S='/PATH/TO/SCRATCH/'; P=json.load(open(S+'ids.json'))[1]; failed=[]
def check(n,ok,d=""):
    print(("PASS " if ok else "FAIL ")+n,d,flush=True)
    if not ok: failed.append(n)
def pose():
    q=next(q for q in json.load(open(S+'data/store.json'))['projects'] if q['id']==P); return json.dumps([o.get('nativePose') for o in q['scenes'][0]['editor_data']['objects']])
WORLD="()=>{const r=document.querySelector('.cb-stage-world').getBoundingClientRect();return [r.left,r.top,r.width,r.height]}"
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome'); ctx=b.new_context(viewport={'width':1700,'height':1000},device_scale_factor=2); page=ctx.new_page(); errs=[]
    page.on('pageerror',lambda e:errs.append(str(e)[:300]))
    page.goto(f'http://localhost:3200/editor/{P}',wait_until='domcontentloaded',timeout=180000); page.wait_for_selector('.cb-stage-world',timeout=180000); time.sleep(9)
    def at(x,y): w=page.evaluate(WORLD); return w[0]+x*w[2]/1920,w[1]+y*w[3]/1080
    host=page.evaluate("()=>{const r=document.querySelector('.studio-stage-host').getBoundingClientRect();return {x:r.left,y:r.top,width:r.width,height:r.height}}")
    def shot(name): page.mouse.move(5,5); time.sleep(.7); im=Image.open(io.BytesIO(page.screenshot(clip=host))).convert('RGB'); im.save(S+'shots/'+name); return im
    def differ(a,b): d=ImageChops.difference(a,b).convert('L').point(lambda v:255 if v>24 else 0); return sum(1 for v in d.getdata() if v)
    p0=pose(); page.keyboard.press('v'); page.mouse.click(*at(1900,20)); page.keyboard.press('e')
    page.mouse.move(*at(1500,760)); page.mouse.down(); page.mouse.move(*at(1520,780),steps=4); page.mouse.up(); time.sleep(.5); check('a closed character: told to open it','first (Select tool V' in page.inner_text('body')); check('and not changed',pose()==p0)
    page.keyboard.press('v'); page.mouse.dblclick(*at(1500,700)); page.wait_for_selector('[data-testid=native-editor]',timeout=60000); time.sleep(5)
    a=shot('p0.png'); page.keyboard.press('Escape') if False else None
    page.keyboard.press('e'); 
    for _ in range(6): page.keyboard.press(']')
    page.mouse.move(*at(1500,760)); time.sleep(.4); page.screenshot(path=S+'shots/p_cursor.png'); check('the circle shows in the pose',page.locator('[data-testid=eraser-cursor]').is_visible(),page.locator('[data-testid=eraser-cursor]').get_attribute('data-size'))
    t=time.time(); page.mouse.move(*at(1380,700)); page.mouse.down(); page.mouse.move(*at(1500,700),steps=20); page.mouse.move(*at(1620,800),steps=20); time.sleep(.4); page.screenshot(path=S+'shots/p1_live.png'); page.mouse.up(); print('drag',round(time.time()-t,2),'s'); time.sleep(.5)
    c=shot('p1.png'); check('erased',differ(a,c)>3000,differ(a,c)); time.sleep(2.5); p1=pose(); check('saved on the character',p1!=p0)
    page.keyboard.press('Meta+z'); time.sleep(1); check('one undo step',differ(a,shot('p2.png'))<60,differ(a,shot('p2.png')))
    page.keyboard.press('Meta+Shift+z'); time.sleep(1); check('redo',differ(c,shot('p3.png'))<60); page.keyboard.press('Meta+z'); time.sleep(1)
    # one part picked: only that one
    page.keyboard.press('v'); page.mouse.click(*at(1510,690)); time.sleep(.6); f=shot('p4.png'); page.keyboard.press('e'); page.mouse.move(*at(1380,700)); page.mouse.down(); page.mouse.move(*at(1500,700),steps=20); page.mouse.move(*at(1620,800),steps=20); page.mouse.up(); time.sleep(.5); g=shot('p5.png'); n=differ(f,g); check('only the picked part is erased',100<n<differ(a,c),(n,differ(a,c)))
    page.keyboard.press('Meta+z'); time.sleep(.8)
    page.keyboard.press('v'); page.mouse.click(*at(1900,60)); time.sleep(.5); page.keyboard.press('e'); page.keyboard.press('Enter'); time.sleep(.4); d=page.locator('.cb-eraser-dialog'); check('options in the pose',d.is_visible()); d.locator('[role=radio]').nth(1).click(); page.keyboard.press('Enter'); time.sleep(.3); check('still in the pose',page.locator('[data-testid=native-editor]').count()==1)
    page.mouse.move(*at(1380,700)); page.mouse.down(); page.mouse.move(*at(1500,700),steps=20); page.mouse.move(*at(1620,800),steps=20); page.mouse.up(); time.sleep(.5); shot('p6.png'); time.sleep(2.5); p6=pose()
    page.reload(); page.wait_for_selector('.cb-stage-world',timeout=180000); time.sleep(9); shot('p7.png'); check('kept after a reload',pose()==p6!=p0)
    print(errs[:5]); check('no page errors',not errs); b.close()
print('FAILED:',failed) if failed else print('ALL PASSED')
