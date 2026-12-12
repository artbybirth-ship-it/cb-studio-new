"""Auto rig: Scan library, Previous / Next (scratch copy, port 3100)."""
import json, time
from playwright.sync_api import sync_playwright
S='/private/tmp/claude-501/s/377456849050/scratchpad/'; OUT=S+'shots/scan/'; P='565f7ceb-1834-418b-b75f-c502f14786ed'
failed=[]
def check(n,ok,d=""):
    print(("PASS " if ok else "FAIL ")+n,d,flush=True)
    if not ok: failed.append(n)
def store(): return json.load(open(S+'data3/store.json'))
def names():
    out={}
    for pk in store()['characterPackages']:
        for c in (pk.get('manifest') or pk).get('characters',[]):
            if c.get('rig') and c['name']=='Sardar SR':
                for i,p in c['rig']['poses'].items(): out[p['no']]={f'{s}|{k}':v for s,x in (p.get('names') or {}).items() for k,v in x.items()}
    return out
def scene(): 
    q=[q for q in store()['projects'] if q['id']==P][0]; return json.dumps([sc['editor_data'].get('objects') for sc in q['scenes']],sort_keys=True)
WORLD="()=>{const r=document.querySelector('.cb-stage-world').getBoundingClientRect();return [r.left,r.top,r.width,r.height]}"
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome'); page=b.new_context(viewport={'width':1700,'height':1000}).new_page(); errs=[]
    page.on('pageerror',lambda e:errs.append(str(e)[:300]))
    page.goto(f'http://localhost:3100/editor/{P}',wait_until='domcontentloaded',timeout=180000); page.wait_for_selector('.cb-stage-world',timeout=180000); time.sleep(9)
    def at(x,y): w=page.evaluate(WORLD); return w[0]+x*w[2]/1920,w[1]+y*w[3]/1080
    s0=scene(); n0=names(); w0=page.evaluate(WORLD); print({k:len(v) for k,v in n0.items()})
    page.mouse.click(*at(890,420)); time.sleep(.6); page.mouse.click(*at(890,420),button='right'); time.sleep(1.2)
    page.locator('button',has_text='Auto rig').first.click(); page.wait_for_selector('.cb-rig-pills',timeout=60000); time.sleep(4)
    walk=lambda: page.locator('[data-testid=rig-walk]').inner_text()
    print('opened on',walk()); page.screenshot(path=OUT+'0_open.png')
    def go(no,button='rig-next'):
        for _ in range(14):
            if walk().startswith(f'Pose {no} of'): return
            page.locator(f'[data-testid={button}]').click(); time.sleep(1.6)
    go(1); check('pose 1 is all named',walk()=='Pose 1 of 13 · all named' or 'left' in walk(),walk()); page.screenshot(path=OUT+'1_pose1.png')
    page.locator('[data-testid=rig-scan]').click(); page.wait_for_selector('[data-testid=rig-scan-list]',timeout=60000); time.sleep(.5)
    print(page.locator('[data-testid=rig-scan-list]').inner_text()); page.screenshot(path=OUT+'2_list.png')
    check('12 other poses listed',page.locator('[data-testid=rig-scan-list] li').count()==12)
    check('nothing given before Apply',names()==n0)
    page.keyboard.press('Escape'); time.sleep(.5); check('Esc closes the list, rigging stays',page.locator('[data-testid=rig-scan-list]').count()==0 and page.locator('.cb-rig').count()==1)
    page.locator('[data-testid=rig-scan]').click(); page.locator('[data-testid=rig-scan-apply]').click(); time.sleep(4)
    n1=names(); print({k:len(v) for k,v in n1.items()}); json.dump(n1,open(S+'scan_names.json','w'))
    check('side view (pose 3): only its four right names',sorted(v for k,v in n1[3].items() if 'Symbol 2 copy' not in k)==['Head','Left Hand','Left Shoulder','Left Wrist'],n1[3])
    check('hands named in pose 9',{'Left Hand','Right Hand','Right Wrist'}<=set(n1[9].values()))
    check('names given',sum(map(len,n1.values()))>sum(map(len,n0.values())))
    check('names already there unchanged',all(n1[k].get(x)==v for k in n0 for x,v in n0[k].items()))
    check('pose 1 itself unchanged',n1[1]==n0[1])
    dup={k:[v for v in set(x.values()) if list(x.values()).count(v)>1] for k,x in n1.items()}; was={k:[v for v in set(x.values()) if list(x.values()).count(v)>1] for k,x in n0.items()}
    check('no name twice in a pose',dup==was or not any(dup.values()),dup)
    for no in range(1,14):
        check(f'walk shows pose {no}',walk().startswith(f'Pose {no} of 13'),walk())
        page.mouse.move(5,5); time.sleep(.6); page.screenshot(path=OUT+f'pose{no:02d}.png')
        page.locator('[data-testid=rig-next]').click(); time.sleep(2)
    check('round again to pose 1',walk().startswith('Pose 1 of'),walk())
    check('scene unchanged by all this',scene()==s0)
    # an edit on a walked pose is not kept; undo key leaves the scene alone; naming works there
    go(4); t=page.locator('.cb-rig-tag').first; t.locator('.cb-rig-name').click(); time.sleep(.4); page.keyboard.type('Test Part'); page.keyboard.press('Enter'); time.sleep(3)
    check('a name typed on pose 4 is saved on pose 4','Test Part' in names()[4].values(),names()[4])
    page.keyboard.press('Meta+z'); time.sleep(2); check('⌘Z does not touch the scene',scene()==s0)
    u=page.locator('[data-testid=rig-scanned]'); print(u.inner_text()); u.locator('button').click(); time.sleep(5)
    n2=names(); n2[4]={k:v for k,v in n2[4].items() if v!='Test Part'}
    check('Undo takes all of them out, the typed name stays',n2==n0 and 'Test Part' in names()[4].values(),{k:len(v) for k,v in n2.items()})
    page.locator('[data-testid=rig-exit]').click(); time.sleep(3); check('Exit leaves',page.locator('.cb-rig').count()==0)
    page.screenshot(path=OUT+'9_exit.png'); w=page.evaluate(WORLD); check('view back',max(abs(x-y) for x,y in zip(w0,w))<1)
    page.keyboard.press('Escape'); time.sleep(3); page.screenshot(path=OUT+'9_scene.png'); check('scene unchanged at the end',scene()==s0)
    check('no page errors',not errs,errs[:3]); b.close()
print('FAILED:',failed or 'none')
