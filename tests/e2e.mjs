// End-to-end suite for Profile Lock. Drives a throwaway Brave over CDP with the unpacked
// extension and a local HTTP server. Never touches the real browser profiles.
//
//   node tests/e2e.mjs [scratch-dir]        (HEADED=1 shows the browser)
//
// Screenshots for visual review land in <scratch>/shots.
import { createServer } from 'node:http';
import { mkdirSync, rmSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from './cdp.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const EXT = join(ROOT, 'extension');
// Every run gets its own folder below the given scratch dir; only that folder is written.
const SCRATCH = join(resolve(process.argv[2] || join(ROOT, '.e2e')), `run-${Date.now().toString(36)}`);
const UDD = join(SCRATCH, 'udd');
const DL = join(SCRATCH, 'downloads');
const SHOTS = join(SCRATCH, 'shots');
const PIN = '4711';
const ADMIN = '908172';
const headless = !process.env.HEADED;

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? '  — ' + detail : ''}`);
};

// ---- local site: a page and an attachment ----
const server = createServer((req, res) => {
  if (req.url.startsWith('/file')) {
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${req.url.slice(1).split('?')[0]}.txt"` });
    return res.end('hello');
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<title>Secret page</title><h1>Secret mail</h1>`);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const SITE = `http://127.0.0.1:${server.address().port}`;

let b, id;
const ext = (p) => `chrome-extension://${id}/${p}`;
const isLock = (u) => !!u && u.startsWith(ext('pages/lock.html'));
const status = async (tid) => b.eval(tid, `chrome.runtime.sendMessage({type:'status'})`);
const msg = async (tid, m) => b.eval(tid, `chrome.runtime.sendMessage(${JSON.stringify(m)})`);
async function waitFor(fn, ms = 6000) { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await sleep(200); } return v; }
const dlFiles = () => (existsSync(DL) ? readdirSync(DL).filter((f) => !f.endsWith('.crdownload') && !f.endsWith('.tmp')) : []);
async function download(name) {
  const tab = await b.open(`${SITE}/${name}`);
  await sleep(2500);
  await b.send('Target.closeTarget', { targetId: tab }).catch(() => {});
  return dlFiles().some((f) => f.startsWith(name));
}
async function shot(tid, name, { dark = false, width = 1280, height = 800 } = {}) {
  writeFileSync(join(SHOTS, `${name}-${dark ? 'dark' : 'light'}.png`), await b.screenshot(tid, { width, height, colorScheme: dark ? 'dark' : 'light' }));
}

async function start(extraArgs = []) {
  b = await launch({ userDataDir: UDD, headless, args: [`--load-extension=${EXT}`, `--disable-extensions-except=${EXT}`, '--keep-alive-for-test', ...extraArgs] });
  const sw = await waitFor(async () => (await b.targets()).find((t) => t.type === 'service_worker' && t.url.endsWith('/sw.js')));
  id = sw ? new URL(sw.url).host : null;
}

async function main() {
  mkdirSync(join(UDD, 'Default'), { recursive: true });
  mkdirSync(DL, { recursive: true });
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(join(UDD, 'Default', 'Preferences'), JSON.stringify({ download: { default_directory: DL, prompt_for_download: false, directory_upgrade: true } }));

  await start(['--lang=de']);
  console.log('Browser:', b.version.Browser, headless ? '(headless)' : '(headed)');
  check('extension loads', !!id);
  if (!id) return;

  // --- first install opens settings, unprotected ---
  const opt = await waitFor(async () => (await b.pages()).find((p) => p.url.startsWith(ext('pages/options.html'))));
  check('first install opens the settings page', !!opt);
  const optId = opt?.targetId || (await b.open(ext('pages/options.html')));
  await sleep(600);
  let s = await status(optId);
  check('fresh profile: nothing configured, settings open', !s.lock.enabled && !s.downloads.block && s.settings.open);
  check('German UI (--lang=de)', (await b.eval(optId, `document.querySelector('[data-i18n=grpLock]').textContent`)) === 'Profilsperre');
  await shot(optId, 'settings-empty');

  // --- downloads allowed while unconfigured ---
  check('unconfigured: download is saved', await download('file-free'));

  // --- configure through the UI ---
  check('download block without any PIN is refused', (await b.eval(optId, `(async()=>{document.getElementById('blockDownloads').checked=true;document.getElementById('save').click();await new Promise(r=>setTimeout(r,800));return document.getElementById('msg').textContent})()`)).includes('PIN'));
  const saved = await b.eval(optId, `(async()=>{
    const $=(i)=>document.getElementById(i);
    $('label').value='Katharina'; $('profilePin').value='${PIN}'; $('lockEnabled').checked=true;
    $('blockDownloads').checked=true; $('blockDownloads').dispatchEvent(new Event('change'));
    $('windowAllowed').checked=true; $('windowAllowed').dispatchEvent(new Event('change')); $('windowMin').value='10';
    $('save').click(); await new Promise(r=>setTimeout(r,1500)); return $('state').textContent + $('msg').textContent })()`);
  check('settings save via UI', saved === 'Gespeichert.', saved);
  s = await status(optId);
  check('configured: lock on, unlocked, downloads blocked, window allowed', s.lock.enabled && !s.lock.locked && s.downloads.block && s.downloads.windowAllowed && s.settings.guard === 'profile');
  await shot(optId, 'settings-configured');
  await shot(optId, 'settings-configured', { dark: true });

  // --- download guard ---
  check('blocked: download is cancelled', !(await download('file-blocked')));
  const pop = await b.open(ext('pages/popup.html'));
  await sleep(600);
  await shot(pop, 'popup-blocked', { width: 320, height: 420 });
  const tryWindow = (pin) => b.eval(pop, `(async()=>{document.getElementById('dlPin').value='${pin}';document.getElementById('dlForm').requestSubmit();await new Promise(r=>setTimeout(r,900));return document.getElementById('msg').textContent})()`);
  check('download window: wrong PIN refused', (await tryWindow('0000')) === 'Falsche PIN.');
  await tryWindow(PIN);
  s = await status(pop);
  check('download window opens for 10 min', s.downloads.openUntil > Date.now() + 9 * 60e3);
  await shot(pop, 'popup-window-open', { width: 320, height: 420 });
  await shot(pop, 'popup-window-open', { width: 320, height: 420, dark: true });
  check('window open: download is saved', await download('file-window'));
  await b.eval(pop, `document.getElementById('dlClose').click()`);
  await sleep(500);
  check('"block again" closes the window', !(await download('file-after-close')));

  // --- download allow list ---
  const setAllow = (text) => b.eval(optId, `(async()=>{const a=document.getElementById('allowList');a.value=${JSON.stringify(text)};a.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('save').click();await new Promise(r=>setTimeout(r,1200));return document.getElementById('msg').textContent})()`);
  check('allow list: invalid line refused with its number', /Zeile 2/.test(await setAllow(`${SITE}/fileok\nnot a host`)));
  check('allow list: valid list saves', (await setAllow(`${SITE}/fileok\nexample.org`)) === '');
  await b.eval(optId, `document.getElementById('allowCard').scrollIntoView({ block: 'center' })`);
  await shot(optId, 'settings-allowlist');
  await shot(optId, 'settings-allowlist', { dark: true });
  check('allow list: listed URL downloads while blocked', await download('fileok-1'));
  check('allow list: other URLs still blocked', !(await download('file-unlisted')));
  check('allow list: a fragment rule is refused, not widened', /Zeile 1/.test(await setAllow(`${SITE}/#/fileok`)));
  check('allow list: host rule saves', (await setAllow('127.0.0.1')) === '');
  check('allow list: host rule lets the host download', await download('filehost-1'));
  check('allow list: restore prefix rule', (await setAllow(`${SITE}/fileok\nexample.org`)) === '');

  // --- settings guard ---
  await msg(optId, { type: 'closeSettings' });
  await b.send('Page.reload', {}, await b.attach(optId)).catch(() => {});
  await sleep(800);
  check('closed settings show the PIN gate', await b.eval(optId, `!document.getElementById('gate').hidden && document.getElementById('settings').hidden`));
  const gate = (pin) => b.eval(optId, `(async()=>{document.getElementById('gatePin').value='${pin}';document.getElementById('gateForm').requestSubmit();await new Promise(r=>setTimeout(r,900));return !document.getElementById('settings').hidden})()`);
  await shot(optId, 'settings-gate');
  check('gate: wrong PIN stays closed', !(await gate('1111')));
  check('gate: profile PIN opens (no admin PIN yet)', await gate(PIN));
  check('save without session is refused', (await msg(optId, { type: 'closeSettings' })) && (await msg(optId, { type: 'saveSettings', patch: { blockDownloads: false } })).error === 'settingsLocked');
  await gate(PIN);
  const optB = await b.open(ext('pages/options.html'));
  await sleep(800);
  check('other settings tab: profile PIN opens it', (await msg(optB, { type: 'openSettings', pin: PIN })).ok);
  await b.eval(optId, `(async()=>{document.getElementById('adminPin').value='${ADMIN}';document.getElementById('save').click();await new Promise(r=>setTimeout(r,1500))})()`);
  check('new admin PIN ends the other tab\'s access', (await msg(optB, { type: 'saveSettings', patch: { blockDownloads: false } })).error === 'settingsLocked');
  check('the tab that set the admin PIN stays open', (await status(optId)).settings.open);
  await b.send('Target.closeTarget', { targetId: optB });
  s = await status(optId);
  check('admin PIN set: it now guards settings', s.adminPin && s.settings.guard === 'admin');
  await msg(optId, { type: 'closeSettings' });
  check('admin set: profile PIN no longer opens settings', !(await msg(optId, { type: 'openSettings', pin: PIN })).ok);
  check('admin PIN opens settings', (await msg(optId, { type: 'openSettings', pin: ADMIN })).ok);
  // A grant belongs to the page that entered the PIN: closing that tab ends it.
  const opt2 = await b.open(ext('pages/options.html'));
  await sleep(800);
  check('second settings tab starts at the gate', await b.eval(opt2, `!document.getElementById('gate').hidden`));
  check('second tab: admin PIN opens it', (await msg(opt2, { type: 'openSettings', pin: ADMIN })).ok);
  await b.send('Target.closeTarget', { targetId: opt2 });
  const opt3 = await b.open(ext('pages/options.html'));
  await sleep(800);
  check('closing the settings tab ends its grant', await b.eval(opt3, `!document.getElementById('gate').hidden`) && (await msg(opt3, { type: 'saveSettings', patch: { blockDownloads: false } })).error === 'settingsLocked');
  await b.send('Target.closeTarget', { targetId: opt3 });
  // Draft: an unsaved change survives the end of access and comes back after the PIN.
  await b.eval(optId, `(async()=>{const l=document.getElementById('label');l.value='Katharina K';l.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await msg(optId, { type: 'closeSettings' });
  await b.eval(optId, `window.dispatchEvent(new Event('focus'))`);
  await sleep(600);
  check('ended access shows the gate', await b.eval(optId, `!document.getElementById('gate').hidden`));
  const restored = await b.eval(optId, `(async()=>{document.getElementById('gatePin').value='${ADMIN}';document.getElementById('gateForm').requestSubmit();await new Promise(r=>setTimeout(r,1200));return document.getElementById('label').value+'|'+document.getElementById('state').textContent})()`);
  check('draft restored as unsaved after the PIN', restored.startsWith('Katharina K|Ungespeichert'), restored);
  await b.eval(optId, `(async()=>{const l=document.getElementById('label');l.value='Katharina';l.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  check('undoing the only change makes the page clean', (await b.eval(optId, `document.getElementById('state').textContent`)).startsWith('Änderungen werden'));
  // Two live tabs: a label-only save must not roll back what the other tab saved.
  const optC = await b.open(ext('pages/options.html'));
  await sleep(800);
  await msg(optC, { type: 'openSettings', pin: ADMIN });
  await b.eval(optC, `window.dispatchEvent(new Event('focus'))`);
  await sleep(500);
  await b.eval(optId, `(async()=>{document.getElementById('windowMin').value='15';document.getElementById('save').click();await new Promise(r=>setTimeout(r,1200))})()`);
  const conflict = await b.eval(optC, `(async()=>{document.getElementById('windowMin').value='30';document.getElementById('save').click();await new Promise(r=>setTimeout(r,1200));return document.getElementById('msg').textContent})()`);
  check('stale tab: conflicting save refused', /anderen Tab/.test(conflict), conflict);
  await b.eval(optC, `(async()=>{document.getElementById('label').value='Katharina';document.getElementById('save').click();await new Promise(r=>setTimeout(r,1200))})()`);
  s = await status(optC);
  check('label-only save keeps the other tab\'s values', s.downloads.windowMin === 15 && s.downloads.block);
  // Stale PIN action: the profile PIN was re-set in another tab; this tab's PIN change is
  // refused and its typed PIN cleared (the admin guard is unchanged, so both tabs stay open).
  const stale = await b.open(ext('pages/options.html'));
  await sleep(800);
  await msg(stale, { type: 'openSettings', pin: ADMIN });
  await b.eval(stale, `window.dispatchEvent(new Event('focus'))`);
  await sleep(500);
  await b.eval(optC, `(async()=>{document.getElementById('profilePin').value='${PIN}';document.getElementById('save').click();await new Promise(r=>setTimeout(r,1500))})()`);
  const st = await b.eval(stale, `(async()=>{document.getElementById('profilePin').value='5555';document.getElementById('save').click();await new Promise(r=>setTimeout(r,1500));return document.getElementById('msg').textContent+'|'+document.getElementById('profilePin').value})()`);
  check('stale tab: PIN change refused, typed PIN cleared', /anderen Tab/.test(st) && st.endsWith('|'), st);
  await b.send('Target.closeTarget', { targetId: stale });
  // Draft of a list edit, while another tab switches the download block off: after the PIN
  // the edit must not come back into the disabled list, and a later save must not store it.
  await b.eval(optId, `window.dispatchEvent(new Event('focus'))`);
  await sleep(500);
  // An invalid line first, so the draft also carries a visible line error.
  await b.eval(optId, `(async()=>{const a=document.getElementById('allowList');a.value+='\\nnew.example\\nnot a host';a.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('save').click();await new Promise(r=>setTimeout(r,1200))})()`);
  await msg(optId, { type: 'closeSettings' });
  await msg(optC, { type: 'openSettings', pin: ADMIN });
  const off = await msg(optC, { type: 'saveSettings', patch: { blockDownloads: false, expect: {} } });
  await b.eval(optId, `window.dispatchEvent(new Event('focus'))`);
  await sleep(600);
  const reauth = await b.eval(optId, `(async()=>{document.getElementById('gatePin').value='${ADMIN}';document.getElementById('gateForm').requestSubmit();await new Promise(r=>setTimeout(r,1200));const a=document.getElementById('allowList');return JSON.stringify({disabled:a.disabled,value:a.value,msg:document.getElementById('msg').textContent,invalid:a.getAttribute('aria-invalid')})})()`);
  const a1 = JSON.parse(reauth);
  check('after the PIN: list disabled, saved value, no old error', a1.disabled && !a1.value.includes('new.example') && !a1.msg && !a1.invalid, reauth);
  const back = await b.eval(optId, `(async()=>{const l=document.getElementById('label');l.value='Katharina L';l.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('save').click();await new Promise(r=>setTimeout(r,1200));return document.getElementById('allowList').value})()`);
  s = await status(optId);
  check('list draft not restored into a switched-off list, nor saved', off.ok && !back.includes('new.example') && !s.downloads.allow.includes('new.example') && s.label === 'Katharina L', JSON.stringify({ back, allow: s.downloads.allow, label: s.label }));
  await b.eval(optId, `(async()=>{const l=document.getElementById('label');l.value='Katharina';document.getElementById('blockDownloads').checked=true;document.getElementById('blockDownloads').dispatchEvent(new Event('change',{bubbles:true}));document.getElementById('windowAllowed').checked=true;document.getElementById('windowAllowed').dispatchEvent(new Event('change',{bubbles:true}));document.getElementById('save').click();await new Promise(r=>setTimeout(r,1200))})()`);
  s = await status(optId);
  check('download block and window back on for the rest', s.downloads.block && s.downloads.windowAllowed);
  await b.send('Target.closeTarget', { targetId: optC });
  check('window still opens with the profile PIN (owner)', (await msg(pop, { type: 'openDownloads', pin: PIN })).ok);

  // --- lock ---
  const secret = await b.open(`${SITE}/inbox`);
  await sleep(1000);
  await b.eval(pop, `document.getElementById('lockNow').click()`).catch(() => {});
  await sleep(1500);
  const after = await b.pages();
  check('lock now: every tab covered', after.length > 0 && after.every((p) => isLock(p.url)), after.map((p) => p.url.slice(0, 60)).join(' | '));
  s = await status(secret);
  check('lock closes the download window', !s.downloads.openUntil);
  check('lock page in German with the name', (await b.eval(secret, `document.getElementById('title').textContent`)) === 'Profil „Katharina“ ist gesperrt');
  check('lock page URL carries no address', (await b.pages()).every((p) => !p.url.includes('#') && !p.url.includes('inbox')), (await b.pages()).map((p) => p.url).join(' | '));
  await shot(secret, 'lock');
  await shot(secret, 'lock', { dark: true });
  for (const u of [`${SITE}/other`, 'brave://settings/passwords', 'brave://history', 'brave://extensions', 'brave://newtab', 'file:///C:/Windows/win.ini', ext('pages/options.html'), ext('pages/popup.html')]) {
    const tid = await b.open(u);
    const ok = await waitFor(async () => isLock(await b.urlOf(tid)), 4000);
    check(`locked: ${u.replace(id, '<id>')} -> lock page`, ok, await b.urlOf(tid));
  }
  await sleep(500);
  check('redirected lock page strips the address', !(await b.pages()).some((p) => p.url.includes('/other')), (await b.pages()).map((p) => p.url).join(' | '));
  check('locked: downloads blocked even without the guard', !(await download('file-locked')));
  check('locked: allow-listed URL blocked too', !(await download('fileok-locked')));
  // A download started by API never passes the navigation redirect: this hits the listeners.
  const apiId = await b.eval(secret, `chrome.downloads.download({ url: '${SITE}/fileok-api' }).catch((e) => String(e))`);
  await sleep(2500);
  check('locked: allow-listed download started directly is cancelled', typeof apiId === 'number' && !dlFiles().some((f) => f.startsWith('fileok-api')), String(apiId));
  const lockedStatus = await status(secret);
  check('status outside settings: host names only, no paths', lockedStatus.downloads.allow.length === 0 && JSON.stringify(lockedStatus.downloads.allowHosts) === '["127.0.0.1","example.org"]', JSON.stringify(lockedStatus.downloads));
  const unlockVia = (tid, pin) => b.eval(tid, `(async()=>{document.getElementById('pin').value='${pin}';document.getElementById('form').requestSubmit();await new Promise(r=>setTimeout(r,1200));return document.getElementById('msg').textContent})()`);
  check('lock: wrong PIN', (await unlockVia(secret, '0000')) === 'Falsche PIN.');
  check('lock: admin PIN does not unlock the profile', (await unlockVia(secret, ADMIN)) === 'Falsche PIN.');
  await unlockVia(secret, PIN).catch(() => {});
  await sleep(1500);
  check('unlock restores the original page', (await b.urlOf(secret))?.startsWith(`${SITE}/inbox`), await b.urlOf(secret));
  check('unlock: no tab left on the lock page', (await b.pages()).every((p) => !isLock(p.url)));

  // --- last window closed while the browser lives -> locked ---
  for (const p of await b.pages()) await b.send('Target.closeTarget', { targetId: p.targetId }).catch(() => {});
  await sleep(1500);
  const re = await b.open(`${SITE}/reopened`);
  check('last window closed -> reopening is locked', await waitFor(async () => isLock(await b.urlOf(re)), 4000));
  await unlockVia(re, PIN).catch(() => {});
  await sleep(1200);

  // --- restart ---
  const pop2 = await b.open(ext('pages/popup.html'));
  await sleep(600);
  check('window reopens after unlock', (await msg(pop2, { type: 'openDownloads', pin: PIN })).ok);
  await b.open(`${SITE}/before-restart`);
  await sleep(1200);
  await b.close();
  await start(['--lang=de', '--restore-last-session']);
  await sleep(3000);
  let ps = await b.pages();
  if (!ps.length) { await b.open(`${SITE}/after-restart`); await sleep(1500); ps = await b.pages(); }
  check('restart: starts locked', ps.length > 0 && ps.every((p) => isLock(p.url)), ps.map((p) => p.url.slice(0, 60)).join(' | '));
  const t2 = ps[0]?.targetId;
  s = await status(t2);
  check('restart closes the download window', !s.downloads.openUntil);

  // --- brute force ---
  let last = '';
  for (let i = 0; i < 5; i++) last = await unlockVia(t2, '9999');
  check('5 wrong PINs -> wait', /erneut/i.test(last), last);
  const during = await msg(t2, { type: 'unlock', pin: PIN });
  check('during the wait even the right PIN is refused', !during.ok && during.wait > 0, JSON.stringify(during));
  check('the wait is per PIN kind: admin gate unaffected', !(await status(t2)).lockoutSecs.admin);
  await b.close();
}

try { await main(); } catch (e) { check('harness', false, e.stack); try { await b?.close(); } catch {} }
await sleep(1000);
rmSync(UDD, { recursive: true, force: true, maxRetries: 5 }); // the throwaway profile; shots stay
server.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed. Screenshots: ${SHOTS}`);
process.exit(failed ? 1 : 0);
