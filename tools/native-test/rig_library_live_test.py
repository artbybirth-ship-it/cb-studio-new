"""Auto rig and the library: the rigged pose is selected and in view, follows Next, a click on a pose rigs it (scratch, port 3100)."""
import json, time
from playwright.sync_api import sync_playwright
S='/private/tmp/claude-501/s/377456849050/scratchpad/'; OUT=S+'shots/scan/'; P='565f7ceb-1834-418b-b75f-c502f14786ed'
failed=[]
def check(n,ok,d=""):
    print(("PASS " if ok else "FAIL ")+n,d,flush=True)
    if not ok: failed.append(n)
def scene():
    q=[q for q in json.load(open(S+'data3/store.json'))['projects'] if q['id']==P][0]; return json.dumps([sc['editor_data'].get('objects') for sc in q['scenes']],sort_keys=True)
CARD="""()=>{const c=document.querySelectorAll('.cb-visual-card.rigged');if(c.length!==1)return {n:c.length};const e=c[0],r=e.getBoundingClientRect();let p=e.parentElement;while(p&&!(/(auto|scroll)/.test(getComputedStyle(p).overflowY)&&p.scrollHeight>p.clientHeight))p=p.parentElement;const b=p?p.getBoundingClientRect():{top:0,bottom:innerHeight};
 const hit=document.elementFromPoint(r.left+r.width/2,r.bottom-8);return {n:1,name:e.querySelector('strong').textContent,inView:r.top>=b.top-1&&r.bottom<=b.bottom+1&&e.contains(hit),scroll:p?p.scrollTop:-1,active:document.querySelectorAll('.cb-visual-card.active').length,page:scrollY}}"""
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome'); page=b.new_context(viewport={'width':1700,'height':900}).new_page(); errs=[]; page.on('pageerror',lambda e:errs.append(str(e)[:300]))
    page.goto(f'http://localhost:3100/editor/{P}',wait_until='domcontentloaded',timeout=180000); page.wait_for_selector('.cb-stage-world',timeout=180000); time.sleep(9); s0=scene()
    w=page.evaluate("()=>{const r=document.querySelector('.cb-stage-world').getBoundingClientRect();return [r.left,r.top,r.width,r.height]}"); x,y=w[0]+890*w[2]/1920,w[1]+420*w[3]/1080
    page.mouse.click(x,y); time.sleep(.6); page.mouse.click(x,y,button='right'); time.sleep(1.2); page.locator('button',has_text='Auto rig').first.click(); page.wait_for_selector('[data-testid=rig-next]',timeout=60000); time.sleep(5)
    walk=lambda: page.locator('[data-testid=rig-walk]').inner_text().split(' ·')[0]
    c=page.evaluate(CARD); check('library opened on the rigged pose, selected and in view',c.get('name','').endswith('01SR') and c.get('inView') and c['active']==0,(walk(),c)); page.screenshot(path=OUT+'lib1.png')
    for no in (2,3,4,5,6,7,8,9): page.locator('[data-testid=rig-next]').click(); time.sleep(1.6)
    time.sleep(1); c=page.evaluate(CARD); check('Next to pose 9: its card is selected and scrolled into view',walk()=='Pose 9 of 13' and c.get('name','').endswith('09SR') and c['inView'] and c['scroll']>0,(walk(),c)); page.screenshot(path=OUT+'lib9.png')
    page.locator('.cb-visual-card',has_text='12SR').click(); time.sleep(3); c=page.evaluate(CARD)
    check('a click on pose 12 opens it in Auto rig',walk()=='Pose 12 of 13' and c.get('name','').endswith('12SR') and c['inView'],(walk(),c)); page.screenshot(path=OUT+'lib12.png')
    page.locator('.cb-visual-card.rigged').click(); time.sleep(1); check('a click on the open pose does nothing',walk()=='Pose 12 of 13')
    page.locator('.cb-library-tabs button',has_text='Background').click(); time.sleep(1); page.locator('[data-testid=rig-next]').click(); time.sleep(3); c=page.evaluate(CARD)
    check('from the Background tab, Next brings the character back',c.get('name','').endswith('13SR') and c['inView'],c)
    page.locator('.cb-visual-card',has_text='01SR').click(); time.sleep(3); c=page.evaluate(CARD); check('a click on the placed pose goes back to it, in view',walk()=='Pose 1 of 13' and c['inView'],c)
    check('scene unchanged',scene()==s0)
    page.locator('[data-testid=rig-exit]').click(); time.sleep(2); c=page.evaluate(CARD); check('Exit: nothing selected, library stays on the character',c['n']==0 and page.locator('.cb-visual-card',has_text='13SR').count()==1,c)
    page.keyboard.press('Escape'); time.sleep(1); n=json.loads(scene()); page.locator('.cb-visual-card',has_text='03SR').click(); time.sleep(5)
    check('after Exit a click adds the pose to the scene again',sum(map(len,json.loads(scene())))==sum(map(len,n))+1)
    check('no page errors',not errs,errs); b.close()
print('FAILED:',failed or 'none')
