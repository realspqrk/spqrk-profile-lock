// End-to-end suite for Profile Lock. Drives a throwaway Brave over CDP with the unpacked
// extension and a local HTTP server. Never touches the real browser profiles.
//
//   node tests/e2e.mjs [scratch-dir]        (HEADED=1 shows the browser)
//
// Screenshots for visual review land in <scratch>/shots.
import { createServer } from 'node:http';
import { mkdirSync, rmSync, writeFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from './cdp.mjs';
import { execFileSync } from 'node:child_process';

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
async function shot(tid, name, { dark = false, width = 1280, height = 800, scale = 1 } = {}) {
  writeFileSync(join(SHOTS, `${name}-${dark ? 'dark' : 'light'}.png`), await b.screenshot(tid, { width, height, scale, colorScheme: dark ? 'dark' : 'light' }));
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
  // Sharp, unfocused, cropped to its content (store screenshots themselves: scripts/store-shots.mjs).
  const popH = await b.eval(pop, `(document.activeElement.blur(), Math.ceil(document.body.getBoundingClientRect().height))`);
  await shot(pop, 'store-popup', { width: 320, height: popH, scale: 2 });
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
  // Store screenshot with realistic entries: shown only (no input event, nothing saved), then put back.
  await b.eval(optId, `(()=>{const a=document.getElementById('allowList');a.dataset.keep=a.value;a.value='labor.example.at\\nhttps://portal.example.at/befunde/\\nbank.example.at';})()`);
  await shot(optId, 'store-allowlist');
  await b.eval(optId, `(()=>{const a=document.getElementById('allowList');a.value=a.dataset.keep;delete a.dataset.keep;})()`);
  check('allow list: listed URL downloads while blocked', await download('fileok-1'));
  check('allow list: other URLs still blocked', !(await download('file-unlisted')));
  check('allow list: a fragment rule is refused, not widened', /Zeile 1/.test(await setAllow(`${SITE}/#/fileok`)));
  check('allow list: host rule saves', (await setAllow('127.0.0.1')) === '');
  check('allow list: host rule lets the host download', await download('filehost-1'));
  check('allow list: restore prefix rule', (await setAllow(`${SITE}/fileok\nexample.org`)) === '');

  // --- idle choices: 1 min to 8 h and never (chrome.idle stops at 4 h: an alarm waits the rest) ---
  const idleOpts = await b.eval(optId, `[...document.getElementById('idleMin').options].map((o) => o.value + '=' + o.text).join('|')`);
  check('idle choices: 1 min to 8 h, then never', idleOpts === '1=1 min|2=2 min|5=5 min|10=10 min|15=15 min|30=30 min|60=1 h|120=2 h|240=4 h|480=8 h|0=Nie', idleOpts);
  const setIdle = (v) => b.eval(optId, `(async()=>{const s=document.getElementById('idleMin');s.value='${v}';s.dispatchEvent(new Event('input',{bubbles:true}));s.dispatchEvent(new Event('change',{bubbles:true}));document.getElementById('save').click();await new Promise(r=>setTimeout(r,1200));return document.getElementById('msg').textContent})()`);
  await setIdle('0');
  check('idle: "never" saves as 0', (await status(optId)).lock.idleMin === 0);
  check('idle: a patch without idleMin keeps "never"', (await msg(optId, { type: 'saveSettings', patch: { label: 'Katharina' } })).ok && (await status(optId)).lock.idleMin === 0);
  await setIdle('480');
  check('idle: 8 h saves', (await status(optId)).lock.idleMin === 480);
  for (const bad of ['', '  ', false, [], null]) await msg(optId, { type: 'saveSettings', patch: { idleMin: bad } });
  check('idle: empty or odd values never turn into "never"', (await status(optId)).lock.idleMin === 480);
  // A wait for 8 h (the alarm after chrome.idle's 4 h) must not outlive a new idle time.
  await b.eval(optId, `chrome.alarms.create('idle-long', { delayInMinutes: 240 })`);
  await setIdle('0');
  check('idle: a new idle time cancels a pending 8 h wait', !(await b.eval(optId, `chrome.alarms.get('idle-long').then((a) => !!a)`)));
  await setIdle('5');
  const idleTable = await b.eval(optId, `import('/lib/idle.js').then((m) => JSON.stringify([['idle', 5], ['idle', 240], ['idle', 480], ['idle', 0], ['locked', 0], ['active', 480]].map(([st, min]) => m.idleStep(st, min)).concat([5, 480, 0].map(m.detectionSecs))))`);
  check('idle: past 4 h an alarm waits the rest; "never" ignores idle, not the screen lock', idleTable === JSON.stringify([{ lock: true }, { lock: true }, { waitMin: 240 }, {}, { lock: true }, { clear: true }, 300, 14400, 14400]), idleTable);

  // --- settings guard ---
  await msg(optId, { type: 'closeSettings' });
  await b.send('Page.reload', {}, await b.attach(optId)).catch(() => {});
  await sleep(300); // the old document may still answer right after the reload request
  await pageReady(optId);
  check('closed settings show the PIN gate', await b.eval(optId, `!document.getElementById('gate').hidden && document.getElementById('settings').hidden`));
  const gate = (pin) => b.eval(optId, `(async()=>{document.getElementById('gatePin').value='${pin}';document.getElementById('gateForm').requestSubmit();await new Promise(r=>setTimeout(r,900));return !document.getElementById('settings').hidden})()`);
  await shot(optId, 'settings-gate');
  check('gate: wrong PIN stays closed', !(await gate('1111')));
  check('gate: profile PIN opens (no admin PIN yet)', await gate(PIN));
  check('save without session is refused', (await msg(optId, { type: 'closeSettings' })) && (await msg(optId, { type: 'saveSettings', patch: { blockDownloads: false } })).error === 'settingsLocked');
  await gate(PIN);
  const optB = await b.open(ext('pages/options.html'));
  await pageReady(optB);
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
  await pageReady(opt2);
  check('second settings tab starts at the gate', await b.eval(opt2, `!document.getElementById('gate').hidden`));
  check('second tab: admin PIN opens it', (await msg(opt2, { type: 'openSettings', pin: ADMIN })).ok);
  await b.send('Target.closeTarget', { targetId: opt2 });
  const opt3 = await b.open(ext('pages/options.html'));
  await pageReady(opt3);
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
  check('undoing the only change makes the page clean', (await b.eval(optId, `document.getElementById('state').textContent`)).startsWith('Änderungen in den Feldern werden'));
  // Two live tabs: a label-only save must not roll back what the other tab saved.
  const optC = await b.open(ext('pages/options.html'));
  await pageReady(optC);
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
  await pageReady(stale);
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

// --- setup: import, export, and the setup script's ?setup= link (fresh profiles) ---
const UDD2 = join(SCRATCH, 'udd-setup');
const SETUP_FILE = {
  format: 'spqrk-profile-lock-setup',
  defaults: { adminPin: '908172', blockDownloads: true },
  profiles: [
    { name: 'Praxis', label: 'Praxis', allowList: ['labor.example.at'] },
    { name: 'Katharina', label: 'Katharina', lockEnabled: true, profilePin: '2468', idleMin: 480, windowAllowed: true, windowMin: 15, allowList: ['Labor.Example.at', 'https://portal.example.at/befunde/'] },
  ],
};
async function freshBrowser(udd, lang = 'de') {
  mkdirSync(join(udd, 'Default'), { recursive: true });
  writeFileSync(join(udd, 'Default', 'Preferences'), JSON.stringify({ download: { default_directory: DL, prompt_for_download: false, directory_upgrade: true } }));
  b = await launch({ userDataDir: udd, headless, args: [`--load-extension=${EXT}`, `--disable-extensions-except=${EXT}`, `--lang=${lang}`] });
  const sw = await waitFor(async () => (await b.targets()).find((t) => t.type === 'service_worker' && t.url.endsWith('/sw.js')));
  id = sw ? new URL(sw.url).host : null;
  await sleep(800);
}
// A freshly opened settings page: wait until its script has rendered, not a fixed time.
const pageReady = (tid) => waitFor(() => b.eval(tid, `!!document.getElementById('gate') && document.readyState === 'complete'`).catch(() => false), 5000).then(() => sleep(300));
const importFile = (tid, json, name) => b.eval(tid, `(async()=>{const dt=new DataTransfer();dt.items.add(new File([${JSON.stringify(json)}],${JSON.stringify(name)},{type:'application/json'}));const i=document.getElementById('importFile');i.files=dt.files;i.dispatchEvent(new Event('change'));await new Promise(r=>setTimeout(r,600));return {opts:[...document.getElementById('setupPick').options].map(o=>o.value+'='+o.text),row:!document.getElementById('setupPickRow').hidden,applyDisabled:document.getElementById('setupApply').disabled,msg:document.getElementById('setupMsg').textContent}})()`);
// Choose an entry, "Übernehmen …", read the confirmation, then "Ersetzen" (or "Abbrechen").
const applyPick = (tid, value, { cancel = false } = {}) => b.eval(tid, `(async()=>{const p=document.getElementById('setupPick');p.value=${JSON.stringify(value)};p.dispatchEvent(new Event('change'));document.getElementById('setupApply').click();await new Promise(r=>setTimeout(r,200));const confirm=document.getElementById('setupConfirm').hidden?'':document.getElementById('setupConfirmText').textContent;document.getElementById(${JSON.stringify(cancel ? 'setupCancel' : 'setupDo')}).click();await new Promise(r=>setTimeout(r,2500));return {confirm,msg:document.getElementById('setupMsg').textContent,applied:document.getElementById('setupApplied').textContent,footer:document.getElementById('msg').textContent}})()`);

async function setupFlow() {
  await freshBrowser(UDD2);
  let opt = (await b.pages()).find((p) => p.url.includes('/pages/options.html'))?.targetId || (await b.open(ext('pages/options.html')));
  await pageReady(opt);
  let r = await importFile(opt, 'not json', 'x.json');
  check('import: a file that is no JSON is refused by name', /x\.json ist keine gültige JSON-Datei/.test(r.msg), r.msg);
  r = await importFile(opt, JSON.stringify(SETUP_FILE), 'praxis.json');
  check('import: a file with two profiles offers both, none chosen yet', r.opts.join('|') === '=Vorlage wählen …|f:0=Praxis (aus praxis.json)|f:1=Katharina (aus praxis.json)' && r.applyDisabled && /2 Vorlagen/.test(r.msg), JSON.stringify(r));
  await b.eval(opt, `document.getElementById('setupCard').scrollIntoView({ block: 'center' })`);
  await shot(opt, 'settings-setup');
  await shot(opt, 'settings-setup', { dark: true });
  const narrow = await b.attach(opt); // narrow first, then scroll: the card moves when the layout wraps
  await b.send('Emulation.setDeviceMetricsOverride', { width: 480, height: 800, deviceScaleFactor: 1, mobile: false }, narrow);
  await sleep(300);
  await b.eval(opt, `(async()=>{const p=document.getElementById('setupPick');p.value='f:1';p.dispatchEvent(new Event('change'));document.getElementById('setupApply').click();await new Promise(r=>setTimeout(r,300));document.getElementById('setupCard').scrollIntoView({ block: 'center' })})()`);
  await shot(opt, 'settings-setup-confirm-narrow', { width: 480, height: 800 });
  await shot(opt, 'settings-setup-confirm-narrow', { width: 480, height: 800, dark: true });
  await b.send('Emulation.clearDeviceMetricsOverride', {}, narrow);
  await b.eval(opt, `document.getElementById('setupCancel').click()`);
  r = await importFile(opt, JSON.stringify({ ...SETUP_FILE, profiles: [...SETUP_FILE.profiles, { name: 'praxis ' }] }), 'dup.json');
  check('import: duplicate names refused, the previous file is dropped', /„praxis“ kommt in der Datei doppelt vor/.test(r.msg) && !r.row, JSON.stringify(r));
  r = await importFile(opt, JSON.stringify({ ...SETUP_FILE, profiles: [SETUP_FILE.profiles[0], { ...SETUP_FILE.profiles[1], allowList: ['ok.at', 'https://x.at/#/a'] }] }), 'bad.json');
  check('import: a bad entry is refused on loading, with name, field and entry', /„Katharina“: Feld „allowList“, Eintrag 2 ist ungültig/.test(r.msg) && !r.row, r.msg);
  r = await importFile(opt, JSON.stringify({ ...SETUP_FILE, defauts: SETUP_FILE.defaults, defaults: undefined }), 'typo.json');
  check('import: a misspelt top-level field is refused by name', /Unbekanntes Feld „defauts“/.test(r.msg) && !r.row, r.msg);
  r = await importFile(opt, JSON.stringify({ ...SETUP_FILE, defaults: [SETUP_FILE.defaults] }), 'arr.json');
  check('import: defaults that are no object are refused', /Feld „defaults“/.test(r.msg) && !r.row, r.msg);
  r = await importFile(opt, JSON.stringify({ ...SETUP_FILE, profile: {} }), 'mixed.json');
  check('import: an export mixed with a profile list is refused', /Unbekanntes Feld/.test(r.msg) && !r.row, r.msg);
  r = await importFile(opt, JSON.stringify(SETUP_FILE), 'praxis.json');
  r = await applyPick(opt, 'f:1', { cancel: true });
  check('setup: cancel changes nothing', r.confirm && !(await status(opt)).lock.hasPin);
  r = await applyPick(opt, 'f:1');
  let s = await status(opt);
  check('setup: the confirmation names the source and points at the profile menu', /„Katharina \(aus praxis\.json\)“ ersetzt sofort alle Einstellungen/.test(r.confirm) && /Profilmenü des Browsers/.test(r.confirm), r.confirm);
  check('setup: import applies every setting', s.label === 'Katharina' && s.lock.enabled && s.lock.hasPin && s.lock.idleMin === 480
    && s.adminPin && s.downloads.block && s.downloads.windowAllowed && s.downloads.windowMin === 15 && s.downloads.allow.join(' ') === 'labor.example.at https://portal.example.at/befunde/', JSON.stringify({ r, s }));
  check('setup: result shown in the card, not in the footer', /„Katharina \(aus praxis\.json\)“ übernommen/.test(r.msg) && !r.footer, JSON.stringify(r));
  check('setup: history names entry and file', /Zuletzt eingerichtet aus „Katharina“ in der Datei praxis\.json/.test(r.applied), r.applied);
  check('setup: the page that applied it keeps access', s.settings.open);
  const legal = await b.eval(opt, `(()=>{const d=document.querySelector('footer.legal details');d.open=true;return {sum:d.querySelector('summary').textContent,text:d.textContent,links:[...d.querySelectorAll('a')].map(a=>a.href)}})()`);
  await b.eval(opt, `window.scrollTo(0, document.body.scrollHeight)`);
  await shot(opt, 'settings-legal');
  check('legal: about, MIT, warranty, privacy, imprint and donation links on the settings page', /Rechtliches/.test(legal.sum) && /MIT-Lizenz/.test(legal.text) && /Ohne Gewähr/.test(legal.text) && /Impressum/.test(legal.text) && /v\d+\.\d+/.test(legal.text) && legal.links.some((h) => h.includes('ko-fi.com')), JSON.stringify(legal).slice(0, 300));
  // An automatic apply carries the settings' change id from when its link arrived: after any
  // save or reset (e.g. in another tab) the worker refuses it, and the page asks instead.
  const idBefore = s.changeId;
  await b.eval(opt, `(async()=>{const l=document.getElementById('label');l.value='Zwischendurch';l.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('save').click();await new Promise(r=>setTimeout(r,1200))})()`);
  const idAfter = (await status(opt)).changeId;
  const stale = await msg(opt, { type: 'applySetup', spec: { label: 'Alt' }, label: 'Alt', file: 'x.json', ifChange: idBefore });
  check('stale automatic apply: refused after a save', idBefore && idAfter && idBefore !== idAfter && stale.error === 'setupStale' && (await status(opt)).label === 'Zwischendurch', JSON.stringify({ idBefore, idAfter, stale }));
  await b.eval(opt, `(async()=>{const l=document.getElementById('label');l.value='Katharina';l.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('save').click();await new Promise(r=>setTimeout(r,1200))})()`);
  // UTF-16 with BOM (Windows PowerShell's Out-File default) imports like UTF-8.
  const u16 = await b.eval(opt, `(async()=>{const s=${JSON.stringify(JSON.stringify(SETUP_FILE))};const u=new Uint8Array(2+s.length*2);u[0]=0xff;u[1]=0xfe;for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);u[2+2*i]=c&255;u[3+2*i]=c>>8;}const dt=new DataTransfer();dt.items.add(new File([u],'utf16.json',{type:'application/json'}));const f=document.getElementById('importFile');f.files=dt.files;f.dispatchEvent(new Event('change'));await new Promise(r=>setTimeout(r,600));return document.getElementById('setupMsg').textContent})()`);
  check('import: a UTF-16 file (PowerShell Out-File) loads', /2 Vorlagen/.test(u16), u16);
  // UTF-32 with BOM (Out-File -Encoding utf32), which the setup script reads too.
  const u32 = await b.eval(opt, `(async()=>{const s=[...${JSON.stringify(JSON.stringify(SETUP_FILE))}];const dv=new DataView(new ArrayBuffer(4+s.length*4));dv.setUint32(0,0xfeff,true);s.forEach((c,i)=>dv.setUint32(4+4*i,c.codePointAt(0),true));const dt=new DataTransfer();dt.items.add(new File([dv.buffer],'utf32.json',{type:'application/json'}));const f=document.getElementById('importFile');f.files=dt.files;f.dispatchEvent(new Event('change'));await new Promise(r=>setTimeout(r,600));return document.getElementById('setupMsg').textContent})()`);
  check('import: a UTF-32 file loads', /2 Vorlagen/.test(u32), u32);
  // "Ersetzen" replaces only the settings it showed: a save elsewhere meanwhile (here: a
  // message, as from another tab) makes the page show the current settings and ask again.
  const ask = await b.eval(opt, `(async()=>{const p=document.getElementById('setupPick');p.value='f:1';p.dispatchEvent(new Event('change'));document.getElementById('setupApply').click();await new Promise(r=>setTimeout(r,300));
    await chrome.runtime.sendMessage({type:'saveSettings',patch:{label:'Anderswo'}});
    document.getElementById('setupDo').click();await new Promise(r=>setTimeout(r,1500));
    const out={open:!document.getElementById('setupConfirm').hidden,text:document.getElementById('setupConfirmText').textContent,label:document.getElementById('label').value};
    document.getElementById('setupCancel').click();out.afterCancel=document.getElementById('setupConfirm').hidden;return out})()`);
  check('confirmation: settings changed elsewhere → current values shown, asked again', ask.open && /inzwischen geändert/.test(ask.text) && /aktuell gespeicherte/.test(ask.text) && ask.label === 'Anderswo' && ask.afterCancel && (await status(opt)).label === 'Anderswo', JSON.stringify(ask));
  await b.eval(opt, `(async()=>{const l=document.getElementById('label');l.value='Katharina';l.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('save').click();await new Promise(r=>setTimeout(r,1200))})()`);
  // Unsaved input is never replaced by a refresh: with a draft here and a save elsewhere, the
  // form keeps the draft, the confirmation says so, and Abbrechen leaves it as it was.
  const keep = await b.eval(opt, `(async()=>{const l=document.getElementById('label');l.value='Entwurf';l.dispatchEvent(new Event('input',{bubbles:true}));
    await chrome.runtime.sendMessage({type:'saveSettings',patch:{label:'Anderswo2'}});
    const p=document.getElementById('setupPick');p.value='f:1';p.dispatchEvent(new Event('change'));document.getElementById('setupApply').click();await new Promise(r=>setTimeout(r,400));
    const out={text:document.getElementById('setupConfirmText').textContent,label:l.value};
    document.getElementById('setupCancel').click();out.after=l.value;return out})()`);
  check('confirmation: an unsaved draft stays, and the confirmation says it is not the saved state', keep.label === 'Entwurf' && keep.after === 'Entwurf' && /ungespeicherten/.test(keep.text), JSON.stringify(keep));
  // Saving while the confirmation is open keeps it; its text follows the form; "Ersetzen" then
  // first shows the newly saved state and asks again.
  const kept = await b.eval(opt, `(async()=>{const w=(ms)=>new Promise(r=>setTimeout(r,ms));const l=document.getElementById('label');l.value='Katharina';l.dispatchEvent(new Event('input',{bubbles:true}));await chrome.runtime.sendMessage({type:'saveSettings',patch:{label:'Katharina'}});
    const p=document.getElementById('setupPick');p.value='f:1';p.dispatchEvent(new Event('change'));document.getElementById('setupApply').click();await w(400);
    l.value='Gespeichert';l.dispatchEvent(new Event('input',{bubbles:true}));const typing=document.getElementById('setupConfirmText').textContent;
    document.getElementById('save').click();await w(1200);
    const afterSave={open:!document.getElementById('setupConfirm').hidden,text:document.getElementById('setupConfirmText').textContent};
    document.getElementById('setupDo').click();await w(800);
    const again={open:!document.getElementById('setupConfirm').hidden,text:document.getElementById('setupConfirmText').textContent};
    document.getElementById('setupCancel').click();
    l.value='Katharina';l.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('save').click();await w(1200);return {typing,afterSave,again}})()`);
  check('confirmation: stays open through Save, text follows the form, Ersetzen asks again first', /verloren|Ungespeichert|ungespeichert/i.test(kept.typing) && kept.afterSave.open && /seither geändert/.test(kept.afterSave.text) && kept.again.open && /aktuell gespeicherte/.test(kept.again.text), JSON.stringify(kept));
  // A file import that finishes while a confirmation is open ends that confirmation (its entry
  // may be gone): "Ersetzen" can never apply something the confirmation did not name.
  const swap = await b.eval(opt, `(async()=>{const p=document.getElementById('setupPick');p.value='f:1';p.dispatchEvent(new Event('change'));document.getElementById('setupApply').click();await new Promise(r=>setTimeout(r,400));
    const before=!document.getElementById('setupConfirm').hidden;
    const dt=new DataTransfer();dt.items.add(new File([${JSON.stringify(JSON.stringify(SETUP_FILE))}],'again.json',{type:'application/json'}));const f=document.getElementById('importFile');f.files=dt.files;f.dispatchEvent(new Event('change'));await new Promise(r=>setTimeout(r,600));
    return {before,after:!document.getElementById('setupConfirm').hidden}})()`);
  check('import: finishing a file read closes a confirmation for another entry', swap.before && !swap.after, JSON.stringify(swap));
  // Overlapping imports: a slow first file finishing after a second one never replaces it, and
  // a file that cannot be read says so and leaves nothing selectable.
  const overlap = await b.eval(opt, `(async()=>{const w=(ms)=>new Promise(r=>setTimeout(r,ms));const orig=File.prototype.arrayBuffer;
    File.prototype.arrayBuffer=function(){ if(this.name==='slow.json') return w(900).then(()=>orig.call(this)); if(this.name==='gone.json') return Promise.reject(new DOMException('gone','NotFoundError')); return orig.call(this); };
    const imp=(name,obj)=>{const dt=new DataTransfer();dt.items.add(new File([JSON.stringify(obj)],name,{type:'application/json'}));const f=document.getElementById('importFile');f.files=dt.files;f.dispatchEvent(new Event('change'));};
    const base=${JSON.stringify(SETUP_FILE)};
    imp('slow.json',{...base,profiles:[base.profiles[0]]});await w(100);imp('fast.json',{...base,profiles:[base.profiles[1]]});await w(1500);
    const opts=[...document.getElementById('setupPick').options].map(o=>o.text).join('|');const sel=document.getElementById('setupPick').value;
    imp('gone.json',base);await w(400);
    const gone={msg:document.getElementById('setupMsg').textContent,opts:[...document.getElementById('setupPick').options].length,apply:document.getElementById('setupApply').disabled};
    File.prototype.arrayBuffer=orig;imp('again.json',base);await w(600);return {opts,sel,gone}})()`);
  check('import: an older, slower file never replaces a newer one', /fast\.json/.test(overlap.opts) && !/slow\.json/.test(overlap.opts) && /Katharina/.test(overlap.opts) && overlap.sel === 'f:0', JSON.stringify(overlap));
  check('import: an unreadable file is reported, nothing stays selectable', /nicht gelesen werden/.test(overlap.gone.msg) && overlap.gone.opts === 1 + 0 && overlap.gone.apply, JSON.stringify(overlap.gone));
  // Back to a clean form: undo the draft, then save the same label elsewhere.
  await b.eval(opt, `(async()=>{const l=document.getElementById('label');l.value='Katharina';l.dispatchEvent(new Event('input',{bubbles:true}));await chrome.runtime.sendMessage({type:'saveSettings',patch:{label:'Katharina'}})})()`);
  const staged = await b.eval(opt, `(async()=>{const p=document.getElementById('setupPick');p.value='f:1';p.dispatchEvent(new Event('change'));document.getElementById('setupApply').click();await new Promise(r=>setTimeout(r,300));const t=()=>document.getElementById('setupConfirmText').textContent;const before=t();document.getElementById('removeAdminPin').click();const during=t();document.getElementById('removeAdminPin').click();const after=t();document.getElementById('setupCancel').click();return {before,during,after}})()`);
  check('confirmation: a staged PIN removal adds the unsaved-changes note, undo removes it', !/Ungespeichert|nicht gespeichert/i.test(staged.before) && staged.during !== staged.before && staged.after === staged.before, JSON.stringify(staged));
  const ex = await msg(opt, { type: 'exportSettings' });
  const rec = (x) => x && Object.keys(x).sort().join() === 'hash,iter,salt' && typeof x.salt === 'string' && /^[0-9a-f]{32}$/.test(x.salt) && /^[0-9a-f]{64}$/.test(x.hash);
  check('export: PINs only as records', ex.ok && rec(ex.profile.profilePin) && rec(ex.profile.adminPin), JSON.stringify(ex.profile));
  const dl = await msg(opt, { type: 'exportSettings', save: true, saveAs: false });
  await sleep(2000);
  const saved = dlFiles().find((f) => f.startsWith('profile-lock-katharina'));
  check('export: saved as a file although downloads are blocked', dl.ok && !!saved && JSON.parse(readFileSync(join(DL, saved), 'utf8')).profile.label === 'Katharina', JSON.stringify(dl) + ' files=' + dlFiles().join(','));
  const sneak = await b.eval(opt, `chrome.downloads.download({ url: 'data:text/plain,x', filename: 'sneak.txt' }).catch((e) => String(e))`);
  await sleep(1500);
  check('export: other downloads from extension pages stay blocked', !dlFiles().some((f) => f.startsWith('sneak')), String(sneak));
  // Round trip: reset, then the exported file brings back the same PINs.
  const idBeforeReset = (await status(opt)).changeId;
  // Unsaved edits are gone after a reset (none of them may come back and be saved later).
  await b.eval(opt, `(()=>{const s=document.getElementById('idleMin');const o=[...s.options].find(x=>x.value!==s.value);s.value=o.value;s.dispatchEvent(new Event('input',{bubbles:true}));s.dispatchEvent(new Event('change',{bubbles:true}))})()`);
  await b.eval(opt, `(async()=>{const x=document.getElementById('reset');x.click();await new Promise(r=>setTimeout(r,150));x.click();await new Promise(r=>setTimeout(r,1000))})()`);
  check('reset before the round trip', !(await status(opt)).lock.hasPin);
  const afterReset = await b.eval(opt, `({idle:document.getElementById('idleMin').value,state:document.getElementById('save').disabled})`);
  check('reset: the form shows the saved values, no edits left over', afterReset.idle === String((await status(opt)).lock.idleMin), JSON.stringify(afterReset));
  const idReset = (await status(opt)).changeId;
  check('a reset counts as a change', idReset && idBeforeReset && idReset !== idBeforeReset, idReset);
  check('reset: the old setup message is gone', !(await b.eval(opt, `document.getElementById('setupMsg').textContent`)));
  r = await importFile(opt, JSON.stringify({ format: 'spqrk-profile-lock-setup', version: 1, profile: ex.profile }), 'profile-lock-katharina.json');
  check('import: a one-profile export is chosen at once', r.opts.length === 2 && !r.applyDisabled, JSON.stringify(r));
  r = await applyPick(opt, 'f:0');
  await msg(opt, { type: 'lock' }).catch(() => {}); // the lock covers this very tab
  let lockTab = await waitFor(async () => (await b.pages()).find((p) => isLock(p.url))?.targetId, 4000);
  await sleep(600);
  const wrong = await msg(lockTab, { type: 'unlock', pin: '1111' });
  await msg(lockTab, { type: 'unlock', pin: '2468' }).catch(() => {}); // unlocking navigates this tab back
  await sleep(800);
  const after = await b.open(`${SITE}/after-import`);
  await sleep(800);
  check('round trip: the exported PIN unlocks, a wrong one does not', !wrong.ok && (await b.urlOf(after)).startsWith(SITE), await b.urlOf(after));
  // A setup link opened while the profile is locked comes back after the PIN and is still pending.
  const locker = await b.open(ext('pages/options.html'));
  await pageReady(locker);
  await msg(locker, { type: 'lock' }).catch(() => {}); // from an extension page: a web page has no runtime messaging
  check('locked link: the profile is locked first', await waitFor(async () => (await b.pages()).some((p) => isLock(p.url)), 4000));
  const link = await b.open(ext('pages/options.html?setup=Nirgends'));
  check('locked link: the link shows the lock page', await waitFor(async () => isLock(await b.urlOf(link)), 4000), await b.urlOf(link));
  await sleep(600);
  await msg(link, { type: 'unlock', pin: '2468' }).catch(() => {});
  await sleep(1500);
  check('locked setup link: back on the settings page after the PIN', (await b.urlOf(link)).startsWith(ext('pages/options.html')), await b.urlOf(link));
  const pend = await b.eval(link, `(async()=>{document.getElementById('gatePin').value='908172';document.getElementById('gateForm').requestSubmit();await new Promise(r=>setTimeout(r,1500));return document.getElementById('setupMsg').textContent})()`);
  check('locked setup link: the setup is still pending after both PINs', /Warten auf die Vorlage „Nirgends“/.test(pend), pend);
  // Applying something else by hand cancels the waiting link: a late template must not overwrite it.
  await importFile(link, JSON.stringify({ format: 'spqrk-profile-lock-setup', profile: { label: 'Chosen' } }), 'chosen.json');
  r = await applyPick(link, 'f:0');
  await sleep(3500); // longer than one retry of the waiting link
  const after2 = await b.eval(link, `JSON.stringify({ pending: sessionStorage.getItem('pendingSetup'), msg: document.getElementById('setupMsg').textContent })`);
  check('manual setup cancels a waiting link', (await status(link)).label === 'Chosen' && JSON.parse(after2).pending === null && /übernommen/.test(JSON.parse(after2).msg), after2);
  await b.close();

  // The setup script's policy path: needs an elevated shell, and must not touch an existing policy.
  let elevated = false;
  try { execFileSync('net', ['session'], { stdio: 'ignore' }); elevated = true; } catch {}
  if (!elevated) { console.log('SKIP  setup script policy path (?setup= with managed storage): run the suite elevated'); return; }
  const polKey = `HKCU\\Software\\Policies\\BraveSoftware\\Brave\\3rdparty\\extensions\\${id}\\policy`;
  // Through the registry API: 10 = no such value, 11 = value present; anything else is unknown, so hands off.
  let exists = null;
  try {
    execFileSync('powershell', ['-NoProfile', '-Command', `try { $k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('${polKey.replace(/^HKCU\\/, '')}'); if ($null -eq $k -or $null -eq $k.GetValue('profiles')) { exit 10 } else { exit 11 } } catch { exit 12 }`], { stdio: 'ignore' });
  } catch (e) { exists = e.status === 10 ? false : e.status === 11 ? true : null; }
  if (exists !== false) { console.log(`SKIP  setup script policy path: ${polKey} ${exists ? 'already holds setups' : 'could not be read'}; not touching it`); return; }
  // The script's folder record lives elsewhere: it must be absent too.
  const mapKey = `Software\\SPQRK\\ProfileLock\\Setup\\${id}`;
  let mapState = null;
  try { execFileSync('powershell', ['-NoProfile', '-Command', `try { $k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('${mapKey}'); if ($null -eq $k) { exit 10 } else { exit 11 } } catch { exit 12 }`], { stdio: 'ignore' }); } catch (e) { mapState = e.status; }
  if (mapState !== 10) { console.log(`SKIP  setup script policy path: HKCU\\${mapKey} ${mapState === 11 ? 'exists' : 'could not be read'}; not touching it`); return; }
  const UDD3 = join(SCRATCH, 'udd-managed');
  const fakeUd = join(SCRATCH, 'ud-fake');
  mkdirSync(fakeUd, { recursive: true });
  writeFileSync(join(fakeUd, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: 'K' }, 'Profile 2': { name: 'P' } } } }));
  const file = join(SCRATCH, 'setup.json');
  writeFileSync(file, JSON.stringify({ ...SETUP_FILE, extensionId: id, profiles: [{ ...SETUP_FILE.profiles[0], braveProfile: 'Profile 2' }, { ...SETUP_FILE.profiles[1], braveProfile: 'Default' }] }));
  const ps = (...a) => execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'profile-lock-setup.ps1'), ...a], { encoding: 'utf8' });
  ps('-Install', '-SetupFile', file, '-Scope', 'User', '-UserDataDir', fakeUd);
  try {
    await freshBrowser(UDD3);
    opt = await b.open(ext('pages/options.html?setup=Katharina'));
    await sleep(3500);
    s = await status(opt);
    check('setup link: a fresh profile takes its setup at once', s.label === 'Katharina' && s.lock.enabled && s.downloads.allow.length === 2, JSON.stringify(s));
    check('setup link: the address loses ?setup', !(await b.urlOf(opt)).includes('setup='));
    const info = await msg(opt, { type: 'setupInfo' });
    check('setup link: the profile records the setup', info.ok && info.applied?.name === 'Katharina' && info.applied?.source === 'admin' && info.names.join() === 'Praxis,Katharina', JSON.stringify(info));
    const pinSave = await b.eval(opt, `(async()=>{const a=document.getElementById('adminPin');a.value='121212';a.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('save').click();await new Promise(r=>setTimeout(r,1500));return document.getElementById('msg').textContent+'|'+document.getElementById('state').textContent})()`);
    check('setup link: the next PIN change saves (no false conflict)', /Gespeichert/.test(pinSave), pinSave);
    const again = await b.open(ext('pages/options.html?setup=Praxis'));
    await sleep(1500);
    const g = await b.eval(again, `!document.getElementById('gate').hidden`);
    const conf = await b.eval(again, `(async()=>{document.getElementById('gatePin').value='121212';document.getElementById('gateForm').requestSubmit();await new Promise(r=>setTimeout(r,1500));return document.getElementById('setupConfirm').hidden?'':document.getElementById('setupConfirmText').textContent})()`);
    check('setup link: a profile with a PIN asks for it, then shows the confirmation', g && /„Praxis \(Vorlage der Verwaltung\)“ ersetzt/.test(conf) && (await status(again)).label === 'Katharina', conf);
    await b.close();
  } finally {
    ps('-Clear', '-ExtensionId', id, '-Scope', 'User');
  }
}

// The UI follows the browser's language (Brave takes it from the OS unless set otherwise):
// German for any de-*, English for en and for every language without its own texts.
async function langFlow() {
  for (const [lang, want, html] of [['en', 'Profile lock', 'en'], ['de-AT', 'Profilsperre', 'de'], ['fr', 'Profile lock', 'en']]) {
    const udd = join(SCRATCH, `udd-lang-${lang}`);
    await freshBrowser(udd, lang);
    const o = await b.open(ext('pages/options.html'));
    await pageReady(o);
    const got = await b.eval(o, `({g:document.querySelector('[data-i18n=grpLock]').textContent,lang:document.documentElement.lang,legal:document.querySelector('[data-i18n=legalTitle]').textContent})`);
    check(`language: browser ${lang} → ${want === 'Profilsperre' ? 'German' : 'English'} UI`, got.g === want && got.lang === html && got.legal.length > 5, JSON.stringify(got));
    if (lang === 'en') await shot(o, 'settings-english');
    await b.close();
    rmSync(udd, { recursive: true, force: true, maxRetries: 5 });
  }
}

try { await main(); await setupFlow(); await langFlow(); } catch (e) { check('harness', false, e.stack); try { await b?.close(); } catch {} }
await sleep(1000);
for (const d of [UDD, UDD2, join(SCRATCH, 'udd-managed'), join(SCRATCH, 'ud-fake')]) rmSync(d, { recursive: true, force: true, maxRetries: 5 }); // throwaway profiles; shots stay
server.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed. Screenshots: ${SHOTS}`);
process.exit(failed ? 1 : 0);
