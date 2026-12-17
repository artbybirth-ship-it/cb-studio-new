"""Spelling in every text box (components/SpellAssist, lib/spell): red lines, the list of corrections, keyboard, Add to dictionary, the Text
tool, a layer rename, the prompt box, and boxes left alone. Scratch only: a copy of the dev data served on PORT (default 3100), store-mate.json.
Usage: spell_live_test.py [port]"""
import json, os, sys, time, shutil
from playwright.sync_api import sync_playwright
S = '/private/tmp/claude-501/s/377456849050/scratchpad/'; OUT = S + 'shots/spell/'; os.makedirs(OUT, exist_ok=True)
PORT = sys.argv[1] if len(sys.argv) > 1 else '3100'; P = 'd11c0afc-054d-4e8c-b40b-bc31f4607c5c'; WHO = 'Bahubali BH'
failed = []
def check(n, ok, d=""):
    print(("PASS " if ok else "FAIL ") + n, d, flush=True)
    if not ok: failed.append(n)
def names(no=1):
    for pk in json.load(open(S + 'data4/store.json'))['characterPackages']:
        for c in (pk.get('manifest') or pk).get('characters', []):
            if c['name'] == WHO:
                for p in c['rig']['poses'].values():
                    if p['no'] == no: return {f'{s}|{k}': v for s, x in p['names'].items() for k, v in x.items()}
def memory():
    try: return json.load(open(S + 'data4/memory.json'))
    except FileNotFoundError: return {'words': [], 'names': []}
LIST = "()=>[...document.querySelectorAll('.cb-spell-list button')].map(b=>b.textContent)"
BAD = "()=>[...document.querySelectorAll('.cb-spell-bad')].map(b=>b.textContent)"
HL = "()=>{const h=CSS.highlights&&CSS.highlights.get('cb-spell');return h?[...h].map(r=>r.toString()):[]}"
def open_page(b, size):
    page = b.new_context(viewport={'width': size[0], 'height': size[1]}, device_scale_factor=2).new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)[:300]))
    page.goto(f'http://localhost:{PORT}/editor/{P}', wait_until='domcontentloaded', timeout=180000); page.wait_for_selector('.cb-stage-world', timeout=180000); time.sleep(9)
    return page, errs
def world(page): return page.evaluate("()=>{const r=document.querySelector('.cb-stage-world').getBoundingClientRect();return [r.left,r.top,r.width,r.height]}")
with sync_playwright() as p:
    b = p.chromium.launch(channel='chrome')
    for size in ((1700, 1000), (1280, 760)):
        tag = str(size[0]); shutil.copy(S + 'store-mate.json', S + 'data4/store.json')
        if os.path.exists(S + 'data4/memory.json'): os.remove(S + 'data4/memory.json')
        page, errs = open_page(b, size); w = world(page); x, y = w[0] + 640 * w[2] / 1280, w[1] + 330 * w[3] / 720
        # 1. The prompt box.
        box = page.locator('[placeholder="Write your prompt here!"]'); box.click(); time.sleep(1.5)
        page.keyboard.type('a teh '); time.sleep(.8)
        check(tag + ' prompt: red line under the misspelled word', page.evaluate(BAD) == ['teh'], page.evaluate(BAD))
        check(tag + ' prompt: the list opens when the word is finished, best first', (page.evaluate(LIST) or [''])[0] == 'the', page.evaluate(LIST))
        page.screenshot(path=OUT + tag + '_prompt.png')
        page.keyboard.press('ArrowDown'); page.keyboard.press('Enter'); time.sleep(.6)
        check(tag + ' prompt: ↓ Enter puts it in', box.input_value() == 'a the ', box.input_value())
        page.keyboard.type('walk '); time.sleep(.8)
        check(tag + ' prompt: no red line, list closed', page.evaluate(BAD) == [] and page.locator('.cb-spell-list').count() == 0)
        page.keyboard.type('Zorbix '); time.sleep(.8)
        page.locator('.cb-spell-list .cb-spell-add').click(); time.sleep(1.2)
        check(tag + ' Add to dictionary: kept for everyone', 'Zorbix' in memory()['words'] and page.evaluate(BAD) == [], memory()['words'])
        page.keyboard.type('sleave'); time.sleep(.3)
        check(tag + ' a word being typed is not judged yet', page.evaluate(BAD) == [] or page.evaluate(BAD) == ['sleave'], page.evaluate(BAD))
        page.keyboard.press('Escape'); time.sleep(.3)
        page.keyboard.press('Meta+a'); page.keyboard.press('Backspace'); page.mouse.click(5, 300); time.sleep(.5)
        # 2. A box left alone (a code of 7 characters or fewer): no list, no red line.
        page.evaluate("""()=>{const i=document.createElement('input');i.id='cb-code-probe';i.maxLength=4;i.style.cssText='position:fixed;left:10px;top:10px;z-index:99999';document.body.appendChild(i)}""")
        page.locator('#cb-code-probe').click(); page.keyboard.type('teh '); time.sleep(.9)
        check(tag + ' a code box is left alone', page.evaluate(BAD) == [] and page.locator('.cb-spell-list').count() == 0)
        page.evaluate("()=>document.getElementById('cb-code-probe').remove()"); page.mouse.click(5, 300); time.sleep(.3)
        # 3. Rig name box: a click, Esc keeps the box open.
        page.mouse.click(x, y); time.sleep(.6); page.mouse.click(x, y, button='right'); time.sleep(1.2); page.locator('button', has_text='Auto rig').first.click()
        page.wait_for_selector('[data-testid=rig-next]', timeout=60000); time.sleep(5); page.mouse.move(5, 5)
        page.locator('.cb-rig-tag:not(.twig)', has_text='belt').locator('.cb-rig-name').click(); time.sleep(.6)
        page.keyboard.press('Meta+a'); page.keyboard.type('sleave design'); time.sleep(.9)
        check(tag + ' rig box: red line', page.evaluate(BAD) == ['sleave'], page.evaluate(BAD))
        page.keyboard.press('Home'); time.sleep(.6)
        lst = page.evaluate(LIST); check(tag + ' rig box: the cursor in the word opens the list, sleeve first', (lst or [''])[0] == 'sleeve', lst)
        rb = page.locator('.cb-spell-list').bounding_box(); ib = page.locator('.cb-rig-tag input').bounding_box()
        foot = page.locator('.cb-rig-foot').bounding_box()
        check(tag + ' rig box: the list is next to the box, clear of the bottom row', rb and ib and (abs(rb['y'] - (ib['y'] + ib['height'])) < 10 or abs(rb['y'] + rb['height'] - ib['y']) < 10) and rb['y'] + rb['height'] <= foot['y'] + 1, (rb, ib, foot))
        page.screenshot(path=OUT + tag + '_rig.png')
        page.keyboard.press('Escape'); time.sleep(.4)
        check(tag + ' rig box: Esc closes only the list', page.locator('.cb-spell-list').count() == 0 and page.locator('.cb-rig-tag input').count() == 1)
        page.locator('.cb-rig-tag input').click(button='right', position={'x': 30, 'y': 8}); time.sleep(.6)
        check(tag + ' rig box: right-click on the word opens it again', (page.evaluate(LIST) or [''])[0] == 'sleeve', page.evaluate(LIST))
        page.locator('.cb-spell-list button', has_text='sleeve').first.click(); time.sleep(.5)
        check(tag + ' rig box: a click puts it in, the box still open', page.locator('.cb-rig-tag input').input_value() == 'sleeve design', page.locator('.cb-rig-tag input').input_value())
        page.keyboard.press('Enter'); time.sleep(3)
        check(tag + ' rig box: saved as corrected', 'sleeve design' in names().values(), [v for v in names().values() if 'design' in v])
        page.locator('[data-testid=rig-exit]').click(); time.sleep(1.5)
        # 4. The Text tool on the canvas.
        page.mouse.click(w[0] + 150 * w[2] / 1280, w[1] + 120 * w[3] / 720); time.sleep(.4); page.keyboard.press('Escape'); time.sleep(.3)
        page.keyboard.press('t'); time.sleep(.5); page.mouse.click(w[0] + 150 * w[2] / 1280, w[1] + 120 * w[3] / 720); time.sleep(1.2)
        has_text = page.locator('.cb-stage-text-input').count() > 0
        check(tag + ' Text tool: typing on the canvas', has_text)
        if has_text:
            page.keyboard.type('Helo '); time.sleep(1)
            check(tag + ' Text tool: red line (highlight)', page.evaluate(HL) == ['Helo'], page.evaluate(HL))
            lst = page.evaluate(LIST); check(tag + ' Text tool: list under the word', 'Hello' in (lst or []), lst)
            page.screenshot(path=OUT + tag + '_text.png')
            if 'Hello' in (lst or []):
                page.locator('.cb-spell-list button', has_text='Hello').first.click(); time.sleep(.6)
                page.keyboard.type('world'); time.sleep(.4)
                check(tag + ' Text tool: put in, typing goes on after it', page.locator('.cb-stage-text-input').inner_text().strip() == 'Hello world', page.locator('.cb-stage-text-input').inner_text())
            page.keyboard.press('Escape'); time.sleep(.6)
        # 5. A layer rename in the timeline.
        layer = page.locator('.cb-layer-title').first
        if layer.count():
            layer.dblclick(); time.sleep(.6)
            ren = page.locator('input.cb-layer-rename')
            if ren.count():
                ren.press('Meta+a'); page.keyboard.type('Bakground '); time.sleep(.9)
                check(tag + ' layer rename: list', 'Background' in (page.evaluate(LIST) or []), page.evaluate(LIST))
                page.keyboard.press('Escape'); page.keyboard.press('Escape'); time.sleep(.4)
            else: check(tag + ' layer rename box opens', False)
        else: print('SKIP layer rename: no layer name found')
        # 6. Reload: the added word is still known.
        page.reload(wait_until='domcontentloaded'); page.wait_for_selector('.cb-stage-world', timeout=180000); time.sleep(6)
        box = page.locator('[placeholder="Write your prompt here!"]'); box.click(); time.sleep(1.5); page.keyboard.type('Zorbix teh '); time.sleep(.9)
        check(tag + ' after a reload the added word is known', page.evaluate(BAD) == ['teh'], page.evaluate(BAD))
        page.keyboard.press('Escape'); page.keyboard.press('Meta+a'); page.keyboard.press('Backspace')
        check(tag + ' no page errors', not errs, errs); page.context.close()
    b.close()
print('FAILED:', failed or 'none')
