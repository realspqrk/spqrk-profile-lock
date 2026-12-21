// Chrome Web Store screenshots (1280x800) for one UI language, the same five for every language:
// 1 lock screen, 2 settings, 3 toolbar popup (composite from store/assets/src/tiles.html),
// 4 download allow list, 5 lock screen in dark mode.
//
//   node scripts/store-shots.mjs <de|en> [outDir]     (default outDir: store/assets/<lang>)
//
// Drives a throwaway Brave with the unpacked extension and --lang=<lang>, through the same
// steps tests/e2e.mjs takes to its screenshots. Never touches the real browser profiles.
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch, sleep } from '../tests/cdp.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const EXT = join(ROOT, 'extension');
const ASSETS = join(ROOT, 'store', 'assets');
const lang = process.argv[2];
if (!['de', 'en'].includes(lang)) { console.error('usage: node scripts/store-shots.mjs <de|en> [outDir]'); process.exit(2); }
const OUT = resolve(process.argv[3] || join(ASSETS, lang));
const PIN = '4711';
const tmp = mkdtempSync(join(tmpdir(), 'pl-shots-'));
const UDD = join(tmp, 'udd');
mkdirSync(join(UDD, 'Default'), { recursive: true });
mkdirSync(OUT, { recursive: true });
writeFileSync(join(UDD, 'Default', 'Preferences'), JSON.stringify({ download: { default_directory: join(tmp, 'dl'), prompt_for_download: false } }));

// A page to lock (the lock screen strips its address).
const server = createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end('<title>Inbox</title><h1>Inbox</h1>'); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const SITE = `http://127.0.0.1:${server.address().port}`;

const b = await launch({ userDataDir: UDD, headless: !process.env.HEADED, args: [`--load-extension=${EXT}`, `--disable-extensions-except=${EXT}`, '--keep-alive-for-test', `--lang=${lang}`] });
async function waitFor(fn, ms = 8000) { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await sleep(200); } return v; }
const save = (tid, name, opts = {}) => b.screenshot(tid, { width: 1280, height: 800, colorScheme: 'light', ...opts }).then((png) => { writeFileSync(join(OUT, name), png); console.log(join(OUT, name)); return png; });

try {
  const sw = await waitFor(async () => (await b.targets()).find((t) => t.type === 'service_worker' && t.url.endsWith('/sw.js')));
  if (!sw) throw new Error('extension did not load');
  const id = new URL(sw.url).host;
  const ext = (p) => `chrome-extension://${id}/${p}`;

  // Settings: the page the first install opens, configured through the UI.
  const opt = (await waitFor(async () => (await b.pages()).find((p) => p.url.startsWith(ext('pages/options.html')))))?.targetId || (await b.open(ext('pages/options.html')));
  await sleep(600);
  const uiLang = await b.eval(opt, 'document.documentElement.lang');
  if (uiLang !== lang) throw new Error(`settings came up in "${uiLang}", not "${lang}"`);
  await b.eval(opt, `(async()=>{
    const $=(i)=>document.getElementById(i);
    $('label').value='Katharina'; $('profilePin').value='${PIN}'; $('lockEnabled').checked=true;
    $('blockDownloads').checked=true; $('blockDownloads').dispatchEvent(new Event('change'));
    $('windowAllowed').checked=true; $('windowAllowed').dispatchEvent(new Event('change')); $('windowMin').value='10';
    $('save').click(); await new Promise(r=>setTimeout(r,1500)) })()`);
  // No card cut off by the sticky save bar: scroll until the next card starts right behind it.
  await save(opt, 'screenshot-2-1280x800.png', { prepare: `(()=>{const bar=document.querySelector('.settings-actions').getBoundingClientRect().top;
    const cards=[...document.querySelectorAll('.settings-card')].filter((c)=>c.offsetParent);
    const i=cards.findIndex((c)=>{const r=c.getBoundingClientRect();return r.top<bar&&r.bottom>bar;});
    if(i>=0)window.scrollBy(0,cards[i+1]?cards[i+1].getBoundingClientRect().top-bar:cards[i].getBoundingClientRect().bottom-bar);})()` });

  // Toolbar popup with a download window just opened: sharp (2x), unfocused, cropped to its content.
  const pop = await b.open(ext('pages/popup.html'));
  await sleep(600);
  await b.eval(pop, `(async()=>{document.getElementById('dlPin').value='${PIN}';document.getElementById('dlForm').requestSubmit();await new Promise(r=>setTimeout(r,900))})()`);
  const popH = await b.eval(pop, `(document.activeElement.blur(), Math.ceil(document.body.getBoundingClientRect().height))`);
  writeFileSync(join(ASSETS, 'src', `popup-${lang}.png`), await b.screenshot(pop, { width: 320, height: popH, scale: 2, colorScheme: 'light' }));
  await b.eval(pop, `document.getElementById('dlClose').click()`);
  await sleep(500);

  // Allow list with realistic entries: saved list first, then shown only (no input event, nothing saved).
  await b.eval(opt, `(async()=>{const a=document.getElementById('allowList');a.value=${JSON.stringify(`${SITE}/fileok\nexample.org`)};a.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('save').click();await new Promise(r=>setTimeout(r,1200))})()`);
  await b.eval(opt, `document.getElementById('allowCard').scrollIntoView({ block: 'center' })`);
  await b.eval(opt, `(()=>{document.getElementById('allowList').value='labor.example.at\\nhttps://portal.example.at/befunde/\\nbank.example.at';})()`);
  await save(opt, 'screenshot-4-1280x800.png');

  // Popup composite (before the lock: a locked profile covers file:// pages too).
  const tiles = await b.open(`${pathToFileURL(join(ASSETS, 'src', 'tiles.html')).href}#popup-${lang}`);
  await sleep(1000);
  await save(tiles, 'screenshot-3-1280x800.png', { colorScheme: undefined });

  // Lock screen, light and dark.
  const page = await b.open(`${SITE}/inbox`);
  await sleep(1000);
  await b.eval(pop, `document.getElementById('lockNow').click()`).catch(() => {});
  if (!(await waitFor(async () => (await b.urlOf(page))?.startsWith(ext('pages/lock.html'))))) throw new Error('profile did not lock');
  await sleep(800);
  // The focused PIN field's blinking caret would land in the shot or not, by chance: hide it.
  await b.eval(page, `document.head.append(Object.assign(document.createElement('style'),{textContent:'*{caret-color:transparent!important}'}))`);
  await save(page, 'screenshot-1-1280x800.png');
  await save(page, 'screenshot-5-1280x800.png', { colorScheme: 'dark' });

} finally {
  await b.close();
  server.close();
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
}
