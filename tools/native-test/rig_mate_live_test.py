"""Auto rig: the matching branch on the other side, names across it, the buttons at the bottom.
Scratch only: a copy of the dev data (Bahubali BH, ex Rudra) served on port 3100. Stores: store-mate.json (pose 1 sleeves unnamed),
store-mate-one.json (only the right sleeve named)."""
import json, time, shutil
from playwright.sync_api import sync_playwright
S='/private/tmp/claude-501/s/377456849050/scratchpad/'; OUT=S+'shots/mate/'; P='d11c0afc-054d-4e8c-b40b-bc31f4607c5c'; WHO='Bahubali BH'
failed=[]
def check(n,ok,d=""):
    print(("PASS " if ok else "FAIL ")+n,d,flush=True)
    if not ok: failed.append(n)
def names(no=1):
    for pk in json.load(open(S+'data4/store.json'))['characterPackages']:
        for c in (pk.get('manifest') or pk).get('characters',[]):
            if c['name']==WHO:
                for p in c['rig']['poses'].values():
                    if p['no']==no: return {f'{s}|{k}':v for s,x in p['names'].items() for k,v in x.items()}
RING="""()=>{const c=document.querySelector('[data-testid=rig-outline]'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let y=0,l=0,r=0,m=c.width/2;for(let i=0;i<d.length;i+=4)if(d[i+3]>150){if(d[i+2]>200&&d[i]<90){((i/4)%c.width<m)?l++:r++}else if(d[i]>200&&d[i+1]>200&&d[i+2]<60)y++}return {yellow:y,left:l,right:r}}"""
LAY="""()=>{const q=s=>[...document.querySelectorAll(s)].map(e=>{const r=e.getBoundingClientRect();return {t:e.textContent,l:e.classList.contains('l'),x0:r.left,x1:r.right,y0:r.top,y1:r.bottom}});const h=document.querySelector('.cb-rig').getBoundingClientRect();
 return {twigs:q('.cb-rig-tag.twig'),main:q('.cb-rig-tag:not(.twig)'),under:document.querySelectorAll('.cb-rig-tag.under').length,black:document.querySelectorAll('[data-rig-line][stroke="#000"]').length,row:q('.cb-rig-row > *'),exit:q('[data-testid=rig-exit]')[0],pills:q('.cb-rig-pills > *'),host:[h.left,h.top,h.right,h.bottom]}}"""
def hit(a,b): return min(a['x1'],b['x1'])-max(a['x0'],b['x0'])>1 and min(a['y1'],b['y1'])-max(a['y0'],b['y0'])>1
def places(tag,l):
    h=l['host']; foot=min(a['y0'] for a in l['row'])
    check(tag+' row order: Auto rig, Auto Name, Scan library, Previous/Next',[a['t'][:9] for a in l['row']][:3]==['Auto rig','Auto Name','Scan libr'] and 'Pose' in l['row'][-1]['t'],[a['t'] for a in l['row']])
    mid=(min(a['x0'] for a in l['row'])+max(a['x1'] for a in l['row']))/2
    check(tag+' row is at the bottom centre',abs(mid-(h[0]+h[2])/2)<3 and max(a['y1'] for a in l['row'])<=h[3]-10,(mid,(h[0]+h[2])/2))
    check(tag+' Exit in the top right corner, clear of the rest',h[2]-l['exit']['x1']<22 and l['exit']['y0']-h[1]<22 and not any(hit(l['exit'],a) for a in l['pills']+l['main']+l['twigs']))
    check(tag+' no box behind the row',not [a['t'] for a in l['main']+l['twigs'] if a['y1']>foot+1],[a['t'] for a in l['main']+l['twigs'] if a['y1']>foot+1])
    check(tag+' no box under the messages',not any(hit(a,c) for a in l['main'] for c in l['pills']),[a['t'] for a in l['main'] if any(hit(a,c) for c in l['pills'])])
def rig(b,size,store):
    shutil.copy(S+store,S+'data4/store.json')
    page=b.new_context(viewport={'width':size[0],'height':size[1]},device_scale_factor=2).new_page(); errs=[]; page.on('pageerror',lambda e:errs.append(str(e)[:300]))
    page.goto(f'http://localhost:3100/editor/{P}',wait_until='domcontentloaded',timeout=180000); page.wait_for_selector('.cb-stage-world',timeout=180000); time.sleep(9)
    w=page.evaluate("()=>{const r=document.querySelector('.cb-stage-world').getBoundingClientRect();return [r.left,r.top,r.width,r.height]}"); x,y=w[0]+640*w[2]/1280,w[1]+330*w[3]/720
    page.mouse.click(x,y); time.sleep(.6); page.mouse.click(x,y,button='right'); time.sleep(1.2); page.locator('button',has_text='Auto rig').first.click(); page.wait_for_selector('[data-testid=rig-next]',timeout=60000); time.sleep(5)
    page.mouse.move(5,5); return page,errs
inner=lambda: {k:v for k,v in names().items() if k.startswith(('Symbol 45|','Symbol 46|'))}
R='Symbol 46|Layer_2|0|9'; L='Symbol 45|Layer_2|0|9'
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome')
    for size in ((1700,1000),(1280,760)):
        tag=str(size[0]); page,errs=rig(b,size,'store-mate.json')
        part=lambda t: page.locator('.cb-rig-tag:not(.twig)',has_text=t)
        l=page.evaluate(LAY); page.screenshot(path=OUT+tag+'_open.png'); places(tag,l)
        part('Right Shoulder').locator('.cb-rig-badge').click(); time.sleep(1.5); page.mouse.move(5,5); time.sleep(.3)
        l=page.evaluate(LAY); page.screenshot(path=OUT+tag+'_shoulders.png'); sides=(sum(a['l'] for a in l['twigs']),sum(not a['l'] for a in l['twigs']))
        check(tag+' both shoulders open',page.locator('[aria-expanded=true]').count()==2 and min(sides)>0,sides)
        check(tag+' no box over another, all on the canvas',not any(hit(a,c) for i,a in enumerate(l['twigs']) for c in l['twigs'][i+1:]) and all(a['x0']>=l['host'][0] and a['x1']<=l['host'][2] for a in l['twigs']),l['under']); places(tag+' branches',l)
        tw=page.locator('.cb-rig-tag.twig'); left=page.locator('.cb-rig-tag.twig.l'); right=page.locator('.cb-rig-tag.twig.r')
        def name_it(box,text):
            box.locator('.cb-rig-name').click(); time.sleep(.5); page.keyboard.press('Meta+a'); page.keyboard.type(text); page.keyboard.press('Enter'); time.sleep(3)
        name_it(left,'button'); check(tag+' a name without left or right is not copied',inner()=={R:'button'},inner())
        name_it(left,'right sleeve design'); check(tag+' the right one named: the left one by itself',inner()=={R:'right sleeve design',L:'left sleeve design'},inner())
        page.screenshot(path=OUT+tag+'_named.png')
        name_it(right,'left cuff'); check(tag+' renamed on the left: its old match follows',inner()=={R:'right cuff',L:'left cuff'},inner())
        name_it(left,'right patch'); name_it(right,'own name'); name_it(left,'right trim'); check(tag+' a name given by hand is kept, and it asks',inner()=={R:'right trim',L:'own name'} and page.locator('.cb-rig',has_text='left trim').count()==1,inner())
        r=page.evaluate(RING); page.screenshot(path=OUT+tag+'_asks.png'); check(tag+' only the part it asks about is blue',r['right']>50 and r['left']==0,r)
        page.locator('.cb-rig-pills button',has_text='No').click(); time.sleep(1); check(tag+' No keeps the name given by hand',inner()=={R:'right trim',L:'own name'},inner())
        left.locator('.cb-rig-name').click(); time.sleep(.8); page.mouse.move(5,5); r=page.evaluate(RING); l=page.evaluate(LAY); page.screenshot(path=OUT+tag+'_selected.png')
        check(tag+' both outlined in blue, the match thinner; both lines black',r['yellow']==0 and r['left']>r['right']*1.2>50 and l['black']==2,(r,l['black'])); page.keyboard.press('Escape'); time.sleep(.5)
        part('Left Shoulder').locator('.cb-rig-badge').click(); time.sleep(.8); check(tag+' closing the other one closes both',tw.count()==0)
        part('Head').locator('.cb-rig-badge').click(); time.sleep(1); n=int(part('Head').locator('.cb-rig-badge').inner_text())
        check(tag+' the head opens alone',page.locator('[aria-expanded=true]').count()==1 and tw.count()==n,tw.count()); part('Head').locator('.cb-rig-badge').click(); time.sleep(.5)
        page.locator('[data-testid=rig-scan]').click(); time.sleep(4); box=page.locator('[data-testid=rig-scan-list]').bounding_box(); l=page.evaluate(LAY); page.screenshot(path=OUT+tag+'_scan.png')
        check(tag+' the Scan library list opens just above the row',box and abs(min(a['y0'] for a in l['row'])-(box['y']+box['height']))<14,box)
        page.locator('[data-testid=rig-exit]').click(); time.sleep(1.5); check(tag+' Exit leaves, no page errors',page.locator('.cb-rig').count()==0 and not errs,errs); page.close()
        # The blue Auto rig button across the two open branches: the missing one gets its name.
        page,errs=rig(b,size,'store-mate-one.json'); part=lambda t: page.locator('.cb-rig-tag:not(.twig)',has_text=t)
        part('Left Shoulder').locator('.cb-rig-badge').click(); time.sleep(1.2)
        page.locator('.cb-rig-row button',has_text='Auto rig').click(); time.sleep(3)
        check(tag+' Auto rig fills in the missing one',inner()=={R:'sleeve design right',L:'sleeve design left'},inner())
        page.locator('[data-testid=rig-exit]').click(); time.sleep(1); check(tag+' no page errors (Auto rig)',not errs,errs); page.close()
        # Pose 7: both wrists are one symbol of the file: the side placed second shows its names with "copy" (only shown, one name kept).
        page,errs=rig(b,size,'store-mate.json'); part=lambda t: page.locator('.cb-rig-tag:not(.twig)',has_text=t)
        for _ in range(6): page.locator('[data-testid=rig-next]').click(); time.sleep(3.5)
        part('Right Wrist').locator('.cb-rig-badge').click(); time.sleep(1.5); page.mouse.move(5,5); time.sleep(.3)
        side=lambda c: [t.strip() for t in page.locator(f'.cb-rig-tag.twig.{c} .cb-rig-name').all_inner_texts()]
        cut=lambda t: t.rsplit(' ',1)[0]
        L7,R7=side('l'),side('r'); copy,plain=(L7,R7) if all(' copy ' in t for t in L7) else (R7,L7)
        page.screenshot(path=OUT+tag+'_copy.png')
        check(tag+' one wrist side shows every name with copy, the other none',len(copy)==len(plain)>0 and all(cut(t).endswith(' copy') for t in copy) and not any(' copy' in t for t in plain),(L7,R7))
        check(tag+' the copy side has the same names plus copy',sorted(cut(t)[:-5] for t in copy)==sorted(cut(t) for t in plain),(copy,plain))
        check(tag+' the message tells about copy',page.locator('.cb-rig, .cb-canvas-notice',has_text='with “copy”').count()>0)
        cs='l' if copy is L7 else 'r'; box=page.locator(f'.cb-rig-tag.twig.{cs}').first
        box.locator('.cb-rig-name').click(); time.sleep(.5)
        check(tag+' the copy box is typed over with its copy',' copy' in page.evaluate("()=>document.activeElement.value||''"),page.evaluate("()=>document.activeElement.value||''"))
        page.keyboard.press('Meta+a'); page.keyboard.type('left cuff copy'); page.keyboard.press('Enter'); time.sleep(3); page.mouse.move(5,5); time.sleep(.3)
        n7=names(7); L7,R7=side('l'),side('r'); copy,plain=(L7,R7) if cs=='l' else (R7,L7)
        check(tag+' saved without copy',('left cuff' in n7.values()) and not any('copy' in v for v in n7.values()),n7)
        check(tag+' plain side shows it, the copy side with copy',any(cut(t)=='left cuff' for t in plain) and any(cut(t)=='left cuff copy' for t in copy),(plain,copy))
        page.screenshot(path=OUT+tag+'_copy_named.png')
        page.locator('[data-testid=rig-exit]').click(); time.sleep(1); check(tag+' no page errors (copy)',not errs,errs); page.close()
    b.close()
print('FAILED:',failed or 'none')
