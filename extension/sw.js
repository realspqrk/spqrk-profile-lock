// Profile Lock — service worker.
//
// Lock model: locked by default. A persistent DNR rule redirects every top-level http(s)
// navigation to the lock page; unlocking adds a *session* allow rule that outranks it.
// Session rules and storage.session die with the browser, so a restart always starts
// locked, without racing session restore. Non-http pages (brave://settings, history,
// newtab, file://, other extension pages) are caught by the tabs listeners.
//
// Download guard: when enabled, every download is cancelled before it gets its final
// name, except inside a time window opened with a PIN. The window is an absolute end
// time in storage.session: a restart, a lock or the end time closes it, no timer needed.
//
// Settings guard: the admin PIN if set, else the profile PIN. A doctor who knows only
// their own profile PIN cannot loosen the download guard when an admin PIN exists.

import { PIN_RE, makePin, checkPin } from './lib/pin.js';

const RULE_REDIRECT = 1;
const RULE_ALLOW = 2;
const LOCK_PATH = '/pages/lock.html';
const SETTINGS_TTL_MS = 10 * 60 * 1000;
const IDLE_CHOICES = [1, 2, 5, 10, 15, 30, 60];
const WINDOW_CHOICES = [5, 10, 15, 30, 60];
const RESTORE_SCHEMES = /^(https?|file|chrome|brave|about):/;
const BADGE_BG = '#ca3f00';

const DEFAULTS = {
  v: 1,
  label: '',
  lock: { enabled: false, pin: null, idleMin: 5 },
  adminPin: null,
  downloads: { block: false, windowAllowed: false, windowMin: 10 },
  fails: 0,
  lockoutUntil: 0,
};

const lockBase = () => chrome.runtime.getURL(LOCK_PATH);
const isLockPage = (url) => !!url && url.startsWith(lockBase());
const lockUrlFor = (url) => lockBase() + (url ? '#' + encodeURIComponent(url) : '');
const t = (key, subs) => chrome.i18n.getMessage(key, subs) || key;

// ---------- state ----------
async function getCfg() {
  const { cfg } = await chrome.storage.local.get('cfg');
  const c = cfg || {};
  return { ...DEFAULTS, ...c, lock: { ...DEFAULTS.lock, ...c.lock }, downloads: { ...DEFAULTS.downloads, ...c.downloads } };
}
const putCfg = (cfg) => chrome.storage.local.set({ cfg });
async function getSess() {
  const s = await chrome.storage.session.get(['unlocked', 'dlUntil', 'settingsUntil']);
  return { unlocked: s.unlocked === true, dlUntil: s.dlUntil || 0, settingsUntil: s.settingsUntil || 0 };
}
const lockActive = (cfg) => cfg.lock.enabled && !!cfg.lock.pin;
const settingsGuard = (cfg) => cfg.adminPin || cfg.lock.pin || null;
const windowPin = (cfg) => cfg.lock.pin || cfg.adminPin || null;
async function isLocked(cfg) {
  cfg ??= await getCfg();
  return lockActive(cfg) && !(await getSess()).unlocked;
}

// ---------- DNR ----------
async function setRedirectRule(on) {
  const addRules = on ? [{
    id: RULE_REDIRECT, priority: 1,
    action: { type: 'redirect', redirect: { regexSubstitution: lockBase() + '#\\1' } },
    condition: { regexFilter: '^(https?://.*)$', resourceTypes: ['main_frame'] },
  }] : [];
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [RULE_REDIRECT], addRules });
}
async function setAllowRule(on) {
  const addRules = on ? [{
    id: RULE_ALLOW, priority: 2, action: { type: 'allow' },
    condition: { regexFilter: '^https?://', resourceTypes: ['main_frame'] },
  }] : [];
  await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [RULE_ALLOW], addRules });
}

// ---------- lock ----------
async function coverTab(tab) {
  const url = tab.pendingUrl || tab.url || '';
  if (isLockPage(url)) return;
  try { await chrome.tabs.update(tab.id, { url: lockUrlFor(url) }); } catch { /* tab gone or not navigable */ }
}
async function coverAll() {
  for (const tab of await chrome.tabs.query({})) await coverTab(tab);
}
/** Ends every temporary grant; covers all tabs if the profile lock is on. */
async function lockNow() {
  const cfg = await getCfg();
  const hadWindow = (await getSess()).dlUntil > Date.now();
  await chrome.storage.session.set({ unlocked: false, dlUntil: 0, settingsUntil: 0 });
  await setAllowRule(false);
  await refreshBadge();
  if (hadWindow) notify('dl-closed', t('notifyWindowClosedTitle'), t('notifyWindowClosedBody'));
  if (lockActive(cfg)) await coverAll();
}

/** Checks a PIN against the allowed records with exponential backoff after 5 misses. */
async function attempt(recs, pin) {
  const cfg = await getCfg();
  const now = Date.now();
  if (cfg.lockoutUntil > now) return { ok: false, wait: Math.ceil((cfg.lockoutUntil - now) / 1000) };
  for (const rec of recs) {
    if (rec && (await checkPin(rec, pin))) {
      if (cfg.fails || cfg.lockoutUntil) { cfg.fails = 0; cfg.lockoutUntil = 0; await putCfg(cfg); }
      return { ok: true };
    }
  }
  cfg.fails = (cfg.fails || 0) + 1;
  if (cfg.fails >= 5) cfg.lockoutUntil = now + Math.min(15 * 60, 30 * 2 ** (cfg.fails - 5)) * 1000;
  await putCfg(cfg);
  return { ok: false, wait: cfg.lockoutUntil > now ? Math.ceil((cfg.lockoutUntil - now) / 1000) : 0 };
}

async function unlock(pin) {
  const cfg = await getCfg();
  if (!lockActive(cfg)) return { ok: true };
  const r = await attempt([cfg.lock.pin], pin);
  if (!r.ok) return r;
  await setAllowRule(true);
  await chrome.storage.session.set({ unlocked: true });
  for (const tab of await chrome.tabs.query({})) {
    if (!isLockPage(tab.url)) continue;
    let target = '';
    try { target = decodeURIComponent(new URL(tab.url).hash.slice(1)); } catch { /* malformed */ }
    if (!RESTORE_SCHEMES.test(target)) target = 'chrome://newtab/';
    await chrome.tabs.update(tab.id, { url: target }).catch(() => {});
  }
  return { ok: true };
}

// ---------- download guard ----------
async function downloadsBlockedNow() {
  const cfg = await getCfg();
  if (await isLocked(cfg)) return true;
  if (!cfg.downloads.block) return false;
  return (await getSess()).dlUntil <= Date.now();
}
chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  downloadsBlockedNow().then(async (block) => {
    if (block) {
      await chrome.downloads.cancel(item.id).catch(() => {});
      await chrome.downloads.erase({ id: item.id }).catch(() => {});
      notify('dl-blocked', t('notifyBlockedTitle'), t('notifyBlockedBody', [item.filename.split(/[\\/]/).pop() || item.url]));
    }
    suggest();
  }, () => suggest());
  return true; // suggest() is called asynchronously
});

async function openDownloadWindow(pin) {
  const cfg = await getCfg();
  if (!cfg.downloads.block || !cfg.downloads.windowAllowed) return { ok: false, error: 'notAllowed' };
  if (await isLocked(cfg)) return { ok: false, error: 'locked' };
  const rec = windowPin(cfg);
  if (!rec) return { ok: false, error: 'notAllowed' };
  const r = await attempt([rec], pin);
  if (!r.ok) return r;
  const until = Date.now() + cfg.downloads.windowMin * 60 * 1000;
  await chrome.storage.session.set({ dlUntil: until });
  await chrome.alarms.create('dl-tick', { periodInMinutes: 0.5 });
  await refreshBadge();
  return { ok: true, until };
}
async function closeDownloadWindow() {
  await chrome.storage.session.set({ dlUntil: 0 });
  await refreshBadge();
  return { ok: true };
}
async function refreshBadge() {
  const { dlUntil } = await getSess();
  const left = dlUntil - Date.now();
  if (left > 0) {
    await chrome.action.setBadgeBackgroundColor({ color: BADGE_BG });
    await chrome.action.setBadgeTextColor?.({ color: '#ffffff' });
    await chrome.action.setBadgeText({ text: `${Math.ceil(left / 60000)}m` });
    await chrome.action.setTitle({ title: t('actionTitleWindow') });
  } else {
    await chrome.action.setBadgeText({ text: '' });
    await chrome.action.setTitle({ title: t('actionTitle') });
    await chrome.alarms.clear('dl-tick');
  }
}
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== 'dl-tick') return;
  const { dlUntil } = await getSess();
  if (dlUntil && dlUntil <= Date.now()) {
    await chrome.storage.session.set({ dlUntil: 0 });
    notify('dl-closed', t('notifyWindowClosedTitle'), t('notifyWindowClosedBody'));
  }
  await refreshBadge();
});

function notify(id, title, message) {
  chrome.notifications?.create(id, { type: 'basic', iconUrl: 'icons/icon-128.png', title, message, priority: 0 }, () => void chrome.runtime.lastError);
}

// ---------- settings ----------
async function status() {
  const cfg = await getCfg();
  const sess = await getSess();
  const now = Date.now();
  const guard = cfg.adminPin ? 'admin' : cfg.lock.pin ? 'profile' : null;
  return {
    label: cfg.label,
    lock: { enabled: cfg.lock.enabled, hasPin: !!cfg.lock.pin, idleMin: cfg.lock.idleMin, locked: lockActive(cfg) && !sess.unlocked },
    adminPin: !!cfg.adminPin,
    downloads: { ...cfg.downloads, openUntil: sess.dlUntil > now ? sess.dlUntil : 0 },
    settings: { guard, open: !guard || sess.settingsUntil > now, openUntil: sess.settingsUntil },
    lockoutSecs: cfg.lockoutUntil > now ? Math.ceil((cfg.lockoutUntil - now) / 1000) : 0,
  };
}

async function openSettings(pin) {
  const cfg = await getCfg();
  const guard = settingsGuard(cfg);
  if (guard) {
    const r = await attempt([guard], pin);
    if (!r.ok) return r;
  }
  await chrome.storage.session.set({ settingsUntil: Date.now() + SETTINGS_TTL_MS });
  return { ok: true };
}

async function saveSettings(p) {
  const cfg = await getCfg();
  const sess = await getSess();
  if (settingsGuard(cfg) && sess.settingsUntil <= Date.now()) return { ok: false, error: 'settingsLocked' };
  if (await isLocked(cfg)) return { ok: false, error: 'locked' };
  const wasActive = lockActive(cfg);

  if (typeof p.label === 'string') cfg.label = p.label.trim().slice(0, 40);
  if (p.newProfilePin != null) {
    if (!PIN_RE.test(String(p.newProfilePin))) return { ok: false, error: 'pinFormat' };
    cfg.lock.pin = await makePin(p.newProfilePin);
  }
  if (p.removeProfilePin) { cfg.lock.pin = null; cfg.lock.enabled = false; }
  if (p.newAdminPin != null) {
    if (!PIN_RE.test(String(p.newAdminPin))) return { ok: false, error: 'pinFormat' };
    cfg.adminPin = await makePin(p.newAdminPin);
  }
  if (p.removeAdminPin) cfg.adminPin = null;
  if (typeof p.lockEnabled === 'boolean') cfg.lock.enabled = p.lockEnabled;
  if (IDLE_CHOICES.includes(Number(p.idleMin))) cfg.lock.idleMin = Number(p.idleMin);
  if (typeof p.blockDownloads === 'boolean') cfg.downloads.block = p.blockDownloads;
  if (typeof p.windowAllowed === 'boolean') cfg.downloads.windowAllowed = p.windowAllowed;
  if (WINDOW_CHOICES.includes(Number(p.windowMin))) cfg.downloads.windowMin = Number(p.windowMin);

  if (cfg.lock.enabled && !cfg.lock.pin) return { ok: false, error: 'needProfilePin' };
  if (cfg.downloads.block && !settingsGuard(cfg)) return { ok: false, error: 'needGuardPin' };
  if (!cfg.downloads.block) cfg.downloads.windowAllowed = false;

  await putCfg(cfg);
  const active = lockActive(cfg);
  await setRedirectRule(active);
  chrome.idle.setDetectionInterval(cfg.lock.idleMin * 60);
  if (active && !wasActive) { // the person who just enabled it stays in
    await setAllowRule(true);
    await chrome.storage.session.set({ unlocked: true });
  }
  if (!cfg.downloads.block || !cfg.downloads.windowAllowed) await closeDownloadWindow();
  // A new guard PIN keeps this settings session open, so the page does not lock its author out.
  if (settingsGuard(cfg) && sess.settingsUntil <= Date.now()) await chrome.storage.session.set({ settingsUntil: Date.now() + SETTINGS_TTL_MS });
  return { ok: true, status: await status() };
}

async function resetAll() {
  const cfg = await getCfg();
  const sess = await getSess();
  if (settingsGuard(cfg) && sess.settingsUntil <= Date.now()) return { ok: false, error: 'settingsLocked' };
  if (await isLocked(cfg)) return { ok: false, error: 'locked' };
  await chrome.storage.local.remove('cfg');
  await chrome.storage.session.set({ unlocked: false, dlUntil: 0, settingsUntil: 0 });
  await setRedirectRule(false);
  await setAllowRule(false);
  await refreshBadge();
  return { ok: true, status: await status() };
}

// ---------- events ----------
async function init(reason) {
  const cfg = await getCfg();
  await setRedirectRule(lockActive(cfg));
  chrome.idle.setDetectionInterval(cfg.lock.idleMin * 60);
  await refreshBadge();
  if (await isLocked(cfg)) await coverAll();
  if (reason === 'install') {
    const self = await chrome.management.getSelf().catch(() => null);
    if (self?.installType !== 'admin') chrome.runtime.openOptionsPage(); // policy installs land in every profile: stay quiet
  }
}
chrome.runtime.onStartup.addListener(() => init('startup'));
chrome.runtime.onInstalled.addListener((d) => init(d.reason));

chrome.tabs.onCreated.addListener(async (tab) => { if (await isLocked()) await coverTab(tab); });
chrome.tabs.onUpdated.addListener(async (_id, info, tab) => {
  if (!info.url && info.status !== 'loading') return;
  if (await isLocked()) await coverTab(tab);
});
// Brave keeps a profile loaded while other profiles run: closing its last window must lock.
chrome.windows.onRemoved.addListener(async () => {
  if ((await chrome.windows.getAll()).length === 0) await lockNow();
});
chrome.idle.onStateChanged.addListener((state) => { if (state !== 'active') lockNow(); });
chrome.commands.onCommand.addListener((cmd) => { if (cmd === 'lock-now') lockNow(); });

const HANDLERS = {
  status: () => status(),
  unlock: (m) => unlock(m.pin),
  lock: () => lockNow().then(() => ({ ok: true })),
  openDownloads: (m) => openDownloadWindow(m.pin),
  closeDownloads: () => closeDownloadWindow(),
  openSettings: (m) => openSettings(m.pin),
  closeSettings: () => chrome.storage.session.set({ settingsUntil: 0 }).then(() => ({ ok: true })),
  saveSettings: (m) => saveSettings(m.patch || {}),
  reset: () => resetAll(),
};
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  // Only this extension's own pages may talk to the worker.
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL(''))) return;
  const run = HANDLERS[msg?.type];
  if (!run) return;
  run(msg).then(reply, (e) => reply({ ok: false, error: String(e?.message || e) }));
  return true;
});
