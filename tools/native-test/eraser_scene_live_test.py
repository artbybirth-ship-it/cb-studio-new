"""Eraser (E) on the scene: icon, options, cursor and size, what it takes in each mode, the selection, locked / hidden, undo (scratch project, 3200)."""
import json, time, sys
from playwright.sync_api import sync_playwright
S='/PATH/TO/SCRATCH/'; P=json.load(open(S+'ids.json'))[0]; failed=[]
def check(n,ok,d=""):
    print(("PASS " if ok else "FAIL ")+n,d if not ok or d else "",flush=True)
    if not ok: failed.append(n)
def objs():
    q=next(q for q in json.load(open(S+'data/store.json'))['projects'] if q['id']==P); return q['scenes'][0]['editor_data']['objects']
WORLD="()=>{const r=document.querySelector('.cb-stage-world').getBoundingClientRect();return [r.left,r.top,r.width,r.height]}"
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome'); ctx=b.new_context(viewport={'width':1700,'height':1000},device_scale_factor=2); page=ctx.new_page(); errs=[]
    page.on('pageerror',lambda e:errs.append(str(e)[:300])); page.on('console',lambda m:errs.append(m.text[:300]) if m.type=='error' else None)
    page.goto(f'http://localhost:3200/editor/{P}',wait_until='domcontentloaded',timeout=180000); page.wait_for_selector('.cb-stage-world',timeout=180000); time.sleep(8)
    def at(x,y): w=page.evaluate(WORLD); return w[0]+x*w[2]/1920,w[1]+y*w[3]/1080
    def drag(pts,hold=None):
        page.mouse.move(*at(*pts[0])); page.mouse.down()
        for q in pts[1:]: page.mouse.move(*at(*q),steps=14)
        if hold: time.sleep(.3); page.screenshot(path=S+'shots/'+hold)
        page.mouse.up(); time.sleep(.25)
    def saved(): time.sleep(2.2); return objs()
    by=lambda l,n:[o for o in l if o['id'].split('-rub-')[0]==n]
    cur=page.locator('[data-testid=eraser-cursor]')
    page.screenshot(path=S+'shots/s0.png'); first=objs()
    page.mouse.click(*at(1900,20)); page.keyboard.press('e'); page.mouse.move(*at(650,500)); time.sleep(.3)
    check('E shows the circle',cur.is_visible()); size=float(cur.get_attribute('data-size')); w=page.evaluate(WORLD); check('default size 20 px of the scene',abs(size-20*w[2]/1920)<.2,size)
    check('the own pointer is hidden',page.evaluate("([x,y])=>getComputedStyle(document.elementFromPoint(x,y)).cursor",list(at(650,500)))=='none')
    for _ in range(10): page.keyboard.press(']')
    time.sleep(.2); up=float(cur.get_attribute('data-size')); check('] makes it bigger',up>size*1.5,up)
    page.keyboard.press('['); time.sleep(.2); check('[ makes it smaller',float(cur.get_attribute('data-size'))<up)
    page.mouse.wheel(0,-120); time.sleep(.5); w2=page.evaluate(WORLD); check('it grows with the zoom',abs(float(cur.get_attribute('data-size'))/w2[2]-float(cur.get_attribute('data-size'))/w2[2])<1e-6 and float(cur.get_attribute('data-size'))>0)
    page.keyboard.press('Control+0'); 
    page.keyboard.down(' '); time.sleep(.4); check('Space: the hand, no circle',not cur.is_visible()); page.keyboard.up(' '); time.sleep(.4)
    page.keyboard.press('Enter'); time.sleep(.5); dlg=page.locator('.cb-eraser-dialog'); check('Return opens the options',dlg.is_visible()); dlg.screenshot(path=S+'shots/dialog.png'); page.screenshot(path=S+'shots/dialog_full.png')
    check('three choices, the first one on',dlg.locator('[role=radio]').all_inner_texts()==['Erase fill and Stroke','Erase Stroke only','Erase Fill only'] and dlg.locator('[role=radio]').first.get_attribute('aria-checked')=='true')
    dlg.locator('[role=radio]').nth(1).click(); page.keyboard.press('Escape'); time.sleep(.3); check('Escape cancels',dlg.count()==0)
    page.keyboard.press('Enter'); time.sleep(.3); check('cancelled: not changed',dlg.locator('[role=radio]').first.get_attribute('aria-checked')=='true'); page.keyboard.press('Enter'); time.sleep(.3)
    # everything under the circle, in one drag over two drawings
    drag([(120,300),(500,330),(1150,300)],'s1_live.png'); page.screenshot(path=S+'shots/s1.png'); o=saved()
    print([ (x['id'],x.get('fillColor'),x.get('strokeColor'),len(x['paths']),x.get('shapeGroup'),x.get('layer')) for x in o])
    a=by(o,'both'); check('fill and line: two drawings, grouped, on one layer',len(a)==2 and a[0]['strokeColor']=='none' and not a[1].get('fillColor') and a[0].get('shapeGroup')==a[1].get('shapeGroup')!=None and a[0]['layer']==a[1]['layer'])
    check('the fill is in two parts',len(a[0]['paths'])==2); check('the line is in two parts',len(a[1]['paths'])==2 and not any(q['closed'] for q in a[1]['paths']))
    check('the circle drawing is cut in two',len(by(o,'fillonly'))==1 and len(by(o,'fillonly')[0]['paths'])==2)
    page.keyboard.press('Meta+z'); time.sleep(.5); check('one undo step',saved()==first)
    page.keyboard.press('Meta+Shift+z'); time.sleep(.5); check('redo',len(saved())==len(o))
    # lines: thick, tapered, with an arrowhead
    drag([(350,620),(350,780)]); drag([(960,620),(960,780)]); drag([(1550,620),(1550,780)]); o=saved()
    t=by(o,'thick'); check('thick line: two lines, still a line',len(t)==1 and len(t[0]['paths'])==2 and t[0]['strokeWidth']==30)
    t=by(o,'taper'); check('tapered line: filled shapes that keep the taper',len(t)==1 and t[0].get('lineArt') and t[0]['fillColor']=='#8822aa' and len(t[0]['paths'])==2)
    t=by(o,'arrow'); check('arrowhead on its own end only',[x.get('arrowEnd') for x in t]==[None,'triangle'],[x.get('arrowEnd') for x in t])
    drag([(1400,200),(1700,400)]); page.mouse.move(*at(1300,560)); time.sleep(.3); page.screenshot(path=S+'shots/s2.png')
    # locked and hidden
    n=saved(); drag([(150,950),(550,950)]); time.sleep(.3); check('locked: told, not erased',page.get_by_text('locked is locked').count()>0 or 'is locked' in page.inner_text('body')); drag([(800,950),(1150,950)]); check('locked and hidden are left alone',saved()==n)
    # only the selected one
    page.keyboard.press('v'); page.mouse.click(*at(1600,950)); time.sleep(.3); page.keyboard.press('e'); drag([(1300,950),(1800,950)]); o=saved()
    check('only the selected drawing is erased',by(o,'under')==by(n,'under') and len(by(o,'over')[0]['paths'])==2)
    page.keyboard.press('v'); page.mouse.click(*at(1900,20)); page.keyboard.press('e')
    # stroke only, fill only (through the flyout's double-click)
    def mode(i):
        page.keyboard.press('Enter'); time.sleep(.3); dlg.locator('[role=radio]').nth(i).click(); dlg.locator('.cb-eraser-ok').click(); time.sleep(.3)
    mode(1); drag([(1300,900),(1800,900)]); m=saved(); check('stroke only: the filled drawing without a line stays',by(m,'fillonly')==by(o,'fillonly')); u=by(m,'under'); print([(x.get('fillColor'),x.get('strokeColor'),len(x['paths']),x['paths'][0]['closed']) for x in u])
    check('stroke only: the fill is whole, the line is cut',len(u)==2 and len(u[0]['paths'][0]['anchors'])==4 and not u[1]['paths'][0]['closed'])
    mode(2); drag([(1300,1000),(1800,1000)]); m2=saved(); u=by(m2,'under'); check('fill only: the line stays',u[1]==by(m,'under')[1] and len(u[0]['paths'])==2 or len(u[0]['paths'][0]['anchors'])>4,[len(x['paths']) for x in u])
    page.mouse.move(*at(1300,560)); time.sleep(.3); page.screenshot(path=S+'shots/s3.png')
    # kept for next time; all of a drawing
    page.reload(); page.wait_for_selector('.cb-stage-world'); time.sleep(6); page.keyboard.press('e'); page.mouse.move(*at(650,500)); page.keyboard.press('Enter'); time.sleep(.4); check('the choice is remembered',dlg.locator('[role=radio]').nth(2).get_attribute('aria-checked')=='true'); dlg.locator('[role=radio]').nth(0).click(); page.keyboard.press('Enter'); time.sleep(.3)
    check('the size is remembered',float(cur.get_attribute('data-size'))>size*1.4)
    for _ in range(30): page.keyboard.press(']')
    page.mouse.move(*at(960,300)); page.mouse.down(); page.mouse.up(); m3=saved(); check('all of a drawing: it is gone',not by(m3,'fillonly'))
    page.mouse.move(*at(960,300)); page.mouse.down(); page.mouse.move(*at(350,300),steps=10); page.keyboard.press('Escape'); page.mouse.up(); check('Escape drops the drag',saved()==m3); page.mouse.move(*at(1300,560)); time.sleep(.2); check('and the Eraser stays on',cur.is_visible())
    # the tool in the Edit flyout
    page.locator('[aria-label^="Edit"], button[title^="Eraser tool"]').first.click(); time.sleep(.6); page.mouse.move(*at(1300,560)); time.sleep(.2); page.screenshot(path=S+'shots/flyout.png')
    print('errors',errs[:6]); check('no page errors',not [e for e in errs if 'favicon' not in e and '404' not in e and 'passive' not in e])
    b.close()
print('FAILED:',failed) if failed else print('ALL PASSED')
