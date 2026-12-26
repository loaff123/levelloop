"""Chromium product checks. No personal files or third-party fixtures."""
from contextlib import contextmanager
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import shutil
import subprocess
from hashlib import sha256
import sys

from playwright.sync_api import sync_playwright, expect
from release import ROOT, WEB, stage

@contextmanager
def site(live):
    if live:
        yield 'https://loaff123.github.io/levelloop/'
        return
    with TemporaryDirectory() as temp:
        stage(Path(temp)/'levelloop')
        handler = partial(SimpleHTTPRequestHandler, directory=temp)
        with ThreadingHTTPServer(('127.0.0.1',0), handler) as server:
            thread=Thread(target=server.serve_forever,daemon=True)
            thread.start()
            try:
                yield f'http://127.0.0.1:{server.server_port}/levelloop/'
            finally:
                server.shutdown()
                thread.join()


def exercise(browser, url, dest, width, height):
    page = browser.new_page(viewport=dict(width=width,height=height))
    page.set_default_timeout(12000)
    errors, requests = [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('requestfailed', lambda r: errors.append(r.url))
    page.on('console',lambda x: errors.append(x.text) if x.type in ['warning','error'] else None)
    page.on('response',lambda r: errors.append(r.url) if r.status>=400 else None)
    page.on('request',lambda r: requests.append((r.method,r.url)))

    def fits():
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
    def download(key):
        with page.expect_download() as pending:
            page.click('#'+key)
        assert pending.value.suggested_filename==key+'.csv'
        assert pending.value.path().read_bytes()==(dest/'cli'/(key+'.csv')).read_bytes()
    def upload(name, raw):
        page.set_input_files('#file',dict(name=name,mimeType='text/csv',buffer=raw))

    page.goto(url)
    page.wait_for_selector('#chart svg')
    page.reload()
    expect(page.locator('#ends')).to_have_text('0044 → 0053')
    expect(page.locator('#gain')).to_have_text('5 / 32')
    expect(page.locator('#length')).to_have_text('5.760 km')
    expect(page.get_by_role('spinbutton',name='Budget in metres')).to_have_count(1)
    expect(page.locator('html')).to_have_attribute('lang','en')
    expect(page.locator('#record')).to_have_text('R027')
    fits()
    page.screenshot(path=dest/f'en-{width}.png',full_page=True)
    page.focus('#simulate')
    page.keyboard.press('Space')
    expect(page.locator('#result')).to_contain_text('largest station shift 25.000 mm')
    expect(page.locator('#result')).to_contain_text('residual 0.000 mm')
    expect(page.locator('#result')).to_contain_text('7.37 standard errors')
    page.click('#affected summary')
    expect(page.locator('#affected')).to_contain_text('0053')
    page.click('#affected summary')
    for item in ['route','stations','audit']:
        download(item)
    page.click('#lang')
    expect(page.locator('html')).to_have_attribute('lang','zh-CN')
    expect(page.locator('#result')).to_contain_text('最大站点偏移 25.000 mm')
    page.evaluate('scrollTo(0,0)')
    fits()
    page.screenshot(path=dest/f'zh-{width}.png',full_page=True)
    page.click('#path [data-id=R030]')
    expect(page.locator('#record')).to_have_text('R030')
    expect(page.locator('.entry[data-id=R030]')).to_be_focused()
    page.keyboard.press('ArrowUp')
    expect(page.locator('#record')).to_have_text('R029')
    page.keyboard.press('Tab')
    expect(page.locator('#simulate')).to_be_focused()
    page.select_option('#filter','blind')
    expect(page.locator('.entry')).to_have_count(32)
    page.select_option('#filter','shared')
    page.fill('#search','R003')
    expect(page.locator('#detail')).to_contain_text('R002, R003, R004')
    page.click('#simulate')
    expect(page.locator('#result')).to_contain_text('25 mm')
    page.click('[data-m="12000"]')
    expect(page.locator('#gain')).to_have_text('9 / 32')
    page.fill('#budget','0')
    expect(page.locator('#route')).to_be_disabled()
    expect(page.locator('#chart')).to_be_hidden()
    page.fill('#budget','-1')
    expect(page.locator('#error')).to_be_visible()
    expect(page.locator('#audit')).to_be_disabled()
    expect(page.locator('#rows')).to_be_hidden()
    page.fill('#budget','6000')
    expect(page.locator('#gain')).to_have_text('5 / 32')
    page.select_option('#sample','keys')
    expect(page.locator('#gain')).to_have_text('1 / 1')
    expect(page.locator('#ends')).to_have_text('2188 → 2435')
    before=len(requests)
    upload('broken.csv',(ROOT/'examples/broken.csv').read_bytes())
    expect(page.locator('#error')).to_contain_text('Disconnected')
    expect(page.locator('#work')).to_be_hidden()
    upload('long-'+'x'*130+'.csv',(ROOT/'examples/river.csv').read_bytes())
    expect(page.locator('#gain')).to_have_text('1 / 32')
    fits()
    page.fill('#budget','')
    upload('tiny.csv',b'id,from,to,mm,m\nX,A,B,999999,10000\nY,B,C,1,1\n')
    expect(page.locator('#budget')).to_be_visible()
    page.fill('#budget','6000')
    expect(page.locator('#ends')).to_have_text('B → C')
    expect(page.locator('#scale')).to_contain_text('999.999000')
    expect(page.locator('#chart')).to_contain_text('0.25')
    upload('chain.csv',b'id,from,to,mm,m\nR,A,B,10,500\nQ,B,C,8,500\n')
    expect(page.locator('#gain')).to_have_text('2 / 2')
    page.click('#simulate')
    expect(page.locator('#result')).to_contain_text('25.000 mm')
    page.select_option('#sample','river')
    expect(page.locator('#gain')).to_have_text('5 / 32')
    assert requests[before:]==[],requests[before:]
    for name in WEB:
        if name=='.nojekyll':
            continue
        data=page.evaluate("""async name=>{
            const r=await fetch(name,{cache:'no-store'})
            if(!r.ok) throw Error(name)
            return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await r.arrayBuffer())))
        }""",name)
        assert bytes(data)==sha256((ROOT/name).read_bytes()).digest(),name
    assert not errors,errors
    assert all(m=='GET' and u.startswith(url) for m,u in requests),requests
    page.close()
    print('PASS',width,height,'assets, layout, keyboard, language, coverage, file privacy, downloads')


if __name__=='__main__':
    output=Path(sys.argv[1]).resolve()
    output.mkdir(parents=True)
    subprocess.run(['node','cli.mjs','demo',output/'cli'],cwd=ROOT,
                   check=True,stdout=subprocess.DEVNULL)
    with site('--live' in sys.argv) as base, sync_playwright() as p:
        with p.chromium.launch(executable_path=shutil.which('chromium')) as b:
            print(base,b.version)
            for view in [(1366,900),(390,844),(320,720),(768,1024)]:
                exercise(b,base,output,*view)
