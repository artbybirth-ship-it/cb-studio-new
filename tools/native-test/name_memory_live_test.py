"""Name memory (lib/nameMemory, lib/memory): names given are remembered with their part's shape; a name box offers the names of parts that look
like it; Auto Name uses a part that looks almost the same. Scratch only: a copy of the dev data served on PORT (default 3100).
1. Bahubali pose 1 (all named, store-mate.json) is opened: its names are remembered.
2. The memory is made another character's ("Sardar SR"), and four names are taken off Bahubali pose 1 (and every other pose's names, so Auto
   Name has nothing else to learn from): the boxes then offer the remembered names, mirrored sides right, and Auto Name gives them back.
Usage: name_memory_live_test.py [port]"""
import json, os, sys, time, shutil
from playwright.sync_api import sync_playwright
S = '/private/tmp/claude-501/s/377456849050/scratchpad/'; OUT = S + 'shots/names/'; os.makedirs(OUT, exist_ok=True)
PORT = sys.argv[1] if len(sys.argv) > 1 else '3100'; P = 'd11c0afc-054d-4e8c-b40b-bc31f4607c5c'; WHO = 'Bahubali BH'
GONE = ['Left Hand', 'Right Feet', 'hair back', 'upper torso']
failed = []
def check(n, ok, d=""):
    print(("PASS " if ok else "FAIL ") + n, d, flush=True)
    if not ok: failed.append(n)
def character(store):
    for pk in store['characterPackages']:
        for c in (pk.get('manifest') or pk).get('characters', []):
            if c['name'] == WHO: return c
def pose1(store): return [p for p in character(store)['rig']['poses'].values() if p['no'] == 1][0]
def memory():
    try: return json.load(open(S + 'data4/memory.json'))
    except FileNotFoundError: return {'words': [], 'names': []}
NAMES = "()=>[...document.querySelectorAll('.cb-spell-list .cb-spell-name')].map(b=>b.textContent)"
def rig(b, size):
    page = b.new_context(viewport={'width': size[0], 'height': size[1]}, device_scale_factor=2).new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)[:300]))
    page.goto(f'http://localhost:{PORT}/editor/{P}', wait_until='domcontentloaded', timeout=180000); page.wait_for_selector('.cb-stage-world', timeout=180000); time.sleep(9)
    w = page.evaluate("()=>{const r=document.querySelector('.cb-stage-world').getBoundingClientRect();return [r.left,r.top,r.width,r.height]}"); x, y = w[0] + 640 * w[2] / 1280, w[1] + 330 * w[3] / 720
    page.mouse.click(x, y); time.sleep(.6); page.mouse.click(x, y, button='right'); time.sleep(1.2); page.locator('button', has_text='Auto rig').first.click()
    page.wait_for_selector('[data-testid=rig-next]', timeout=60000); time.sleep(5); page.mouse.move(5, 5); return page, errs
with sync_playwright() as p:
    b = p.chromium.launch(channel='chrome')
    for size in ((1700, 1000), (1280, 760)):
        tag = str(size[0])
        # 1. Remembered.
        shutil.copy(S + 'store-mate.json', S + 'data4/store.json')
        if os.path.exists(S + 'data4/memory.json'): os.remove(S + 'data4/memory.json')
        page, errs = rig(b, size); time.sleep(3)
        mem = memory()['names']; given = {v for x in pose1(json.load(open(S + 'store-mate.json')))['names'].values() for v in x.values()}
        check(tag + ' the names in sight are remembered with their shapes', len(mem) >= 15 and {'Head', 'Left Hand', 'Right Feet'} <= {r['name'] for r in mem} and all(len(r['shape']) == 44 for r in mem), (len(mem), sorted({r['name'] for r in mem})[:8]))
        check(tag + ' every remembered name is one that was given', {r['name'] for r in mem} <= given, {r['name'] for r in mem} - given)
        check(tag + ' no page errors (1)', not errs, errs); page.context.close()
        # 2. Another character's memory; four names off.
        mem = memory(); [r.update(key='sardar-sim|' + r['key'], character='Sardar SR') for r in mem['names']]; json.dump(mem, open(S + 'data4/memory.json', 'w'))
        store = json.load(open(S + 'store-mate.json')); places = {}; symbols = {}
        for pose in character(store)['rig']['poses'].values():
            if pose['no'] != 1: pose['names'] = {}
        for sym, parts in pose1(store)['names'].items():
            for place, name in list(parts.items()):
                if name in GONE: places[name] = place; symbols[name] = sym; del parts[place]
        json.dump(store, open(S + 'data4/store.json', 'w'))
        check(tag + ' the four parts were found', len(places) == 4, places)
        page, errs = rig(b, size)
        box = lambda name: page.locator(f'.cb-rig-tag[data-rig-key="{places[name]}"]')
        def offered(name):
            box(name).locator('.cb-rig-name').click(); time.sleep(1.2); return page.evaluate(NAMES)
        got = offered('Left Hand'); page.screenshot(path=OUT + tag + '_left_hand.png')
        check(tag + ' the Left Hand box offers "Left Hand" first', got[:1] == ['Left Hand'], got)
        page.keyboard.press('Escape'); page.keyboard.press('Escape'); time.sleep(.5)
        got = offered('Right Feet'); check(tag + ' the Right Feet box offers "Right Feet" (its side), not "Left Feet"', got[:1] == ['Right Feet'] and 'Left Feet' not in got, got)
        page.keyboard.press('Escape'); page.keyboard.press('Escape'); time.sleep(.5)
        offered('upper torso'); page.keyboard.type('tor'); time.sleep(1)
        got = page.evaluate(NAMES); check(tag + ' typing narrows the names to those containing it', got and all('tor' in g.lower() for g in got) and 'upper torso' in got, got)
        page.keyboard.press('Escape'); page.keyboard.press('Escape'); time.sleep(.5)
        offered('Left Hand'); page.locator('.cb-spell-list .cb-spell-name', has_text='Left Hand').first.click(); time.sleep(.4); page.keyboard.press('Enter'); time.sleep(3)
        now = pose1(json.load(open(S + 'data4/store.json')))['names']
        check(tag + ' a picked name is saved', now.get(symbols['Left Hand'], {}).get(places['Left Hand']) == 'Left Hand', places['Left Hand'])
        page.mouse.move(5, 5); time.sleep(.3)
        page.locator('.cb-rig-row button', has_text='Auto Name').click(); time.sleep(3)
        now = pose1(json.load(open(S + 'data4/store.json')))['names']; flat = {n: now.get(symbols[n], {}).get(places[n]) for n in GONE}
        check(tag + ' Auto Name gives back the names only the memory knows', flat['hair back'] == 'hair back' and flat['upper torso'] == 'upper torso', flat)
        page.screenshot(path=OUT + tag + '_auto_name.png')
        check(tag + ' no page errors (2)', not errs, errs); page.context.close()
    b.close()
print('FAILED:', failed or 'none')
