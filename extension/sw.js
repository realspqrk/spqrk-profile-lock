// Profile Lock — service worker.
//
// Lock model: locked by default. A persistent DNR rule redirects every top-level http(s)
// navigation to the lock page; unlocking adds a *session* allow rule that outranks it.
// Session rules and storage.session die with the browser, so a restart always starts
// locked, without racing session restore. Non-http pages (brave://settings, history,
// newtab, file://, other extension pages) are caught by the tabs listeners.
//
// Covering an open page: an opaque cover goes in first (the page becomes inert), then the
// tab navigates to the lock page. A "Leave site?" dialog can stop that navigation; the
// cover stays and the tab is retried whenever it is activated.
//
// The lock page URL never carries the original address in view: the worker keeps restore
// targets per tab in storage.session (DNR redirects pass it once in the fragment, which
// the lock page hands over and strips at once).
//
// Download guard: when enabled, every download is cancelled, except inside a time window
// opened with a PIN. The window is an absolute end time in storage.session: a restart, a
// lock or the end time closes it, no timer needed. Errors fail closed.
//
// Settings guard: the admin PIN if set, else the profile PIN. A grant belongs to the one
// settings page that entered the PIN and ends when that page closes or reloads, on lock,
// on the explicit button, or after 10 minutes.
//
// Inactivity: machine idle (chrome.idle), the OS screen lock, and time since this
// profile last had focus (another profile in use counts as inactivity here). Idle time
// "never" (0) turns off only the idle timer (screen lock, last window, restart still lock); past 4 h an alarm waits the rest (lib/idle.js).
//
// Every state change runs through one queue, so a lock can never be overtaken by a slower
// unlock that started earlier.

import { PIN_RE, makePin, checkPin } from './lib/pin.js';
import { parseList, matches as allowListed, hostsOf } from './lib/allowlist.js';
import { IDLE_CHOICES, WINDOW_CHOICES, FILE_FORMAT, checkSetup, exportSetup } from './lib/setup.js';
import { IDLE_API_MAX_MIN, detectionSecs, idleStep } from './lib/idle.js';

const RULE_REDIRECT = 1;
const RULE_ALLOW = 2;
const LOCK_PATH = '/pages/lock.html';
const SETTINGS_TTL_MS = 10 * 60 * 1000;
const RESTORE_SCHEMES = /^(https?|file|chrome|brave|about):/;
const BADGE_BG = '#ca3f00';
const COVER_ID = '__spqrk_profile_lock_cover';

const DEFAULTS = {
  v: 1,
  label: '',
  lock: { enabled: false, pin: null, idleMin: 5 },
  adminPin: null,
  downloads: { block: false, windowAllowed: false, windowMin: 10, allow: [] },
  failures: { profile: { n: 0, until: 0 }, admin: { n: 0, until: 0 } },
  setup: null, // { name, at } of the last applied setup, for the settings page
};

const lockBase = () => chrome.runtime.getURL(LOCK_PATH);
const isLockPage = (url) => !!url && url.startsWith(lockBase());
const t = (key, subs) => chrome.i18n.getMessage(key, subs) || key;

// ---------- queue ----------
let chain = Promise.resolve();
function serial(fn) {
  const run = chain.then(fn);
  chain = run.catch(() => {});
  return run;
}

// ---------- state ----------
async function getCfg() {
  const { cfg } = await chrome.storage.local.get('cfg');
  const c = cfg || {};
  const f = c.failures || {};
  return {
    ...DEFAULTS, ...c,
    lock: { ...DEFAULTS.lock, ...c.lock },
    downloads: { ...DEFAULTS.downloads, ...c.downloads },
    failures: { profile: { ...DEFAULTS.failures.profile, ...f.profile }, admin: { ...DEFAULTS.failures.admin, ...f.admin } },
  };
}
const putCfg = (cfg) => chrome.storage.local.set({ cfg });
const SESSION_KEYS = ['unlocked', 'dlUntil', 'targets', 'blurredAt'];
async function getSess() {
  const s = await chrome.storage.session.get(SESSION_KEYS);
  return { unlocked: s.unlocked === true, dlUntil: s.dlUntil || 0, targets: s.targets || {}, blurredAt: s.blurredAt || 0 };
}
const lockActive = (cfg) => cfg.lock.enabled && !!cfg.lock.pin;
const guardKind = (cfg) => (cfg.adminPin ? 'admin' : cfg.lock.pin ? 'profile' : null);
const pinOf = (cfg, kind) => (kind === 'admin' ? cfg.adminPin : cfg.lock.pin);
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

// ---------- cover (runs inside web pages) ----------
// A modal <dialog> joins the top layer above any dialog the page already shows, and makes
// the rest of the page inert. Falls back to a fixed overlay where showModal is refused.
function installCover(id, text) {
  if (document.getElementById(id)) return;
  const host = document.createElement('dialog');
  host.id = id;
  host.style.cssText = 'all:initial;position:fixed;inset:0;width:100vw;height:100vh;max-width:none;max-height:none;margin:0;padding:0;border:0;z-index:2147483647;background:#182029;display:grid;place-items:center;color:#f2f5fa;font:600 20px "Segoe UI",system-ui,sans-serif;';
  host.textContent = text;
  host.addEventListener('cancel', (e) => e.preventDefault());
  document.documentElement.append(host);
  try { host.showModal(); } catch { host.setAttribute('open', ''); if (document.body) document.body.inert = true; }
}
function removeCover(id) {
  const host = document.getElementById(id);
  try { host?.close(); } catch {}
  host?.remove();
  if (document.body) document.body.inert = false;
}

// ---------- lock ----------
// Restore targets have their own small queue: tab listeners write them while a lock runs.
let targetChain = Promise.resolve();
function editTargets(fn) {
  const run = targetChain.then(async () => {
    const { targets } = await getSess();
    if (fn(targets) !== false) await chrome.storage.session.set({ targets });
  });
  targetChain = run.catch(() => {});
  return run;
}
const rememberTarget = (tabId, url) => {
  // Web and browser pages, and this extension's own settings page (a setup link opened while
  // locked must come back after the PIN); no other extension pages.
  const ownSettings = (url || '').startsWith(chrome.runtime.getURL('pages/options.html'));
  if ((!RESTORE_SCHEMES.test(url || '') && !ownSettings) || isLockPage(url)) return Promise.resolve();
  // Keep the owner's page, not what someone typed while locked.
  return editTargets((targets) => (targets[tabId] ? false : void (targets[tabId] = url)));
};
const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
async function coverTab(tab, { withCover = false } = {}) {
  const url = (tab.pendingUrl && !isLockPage(tab.pendingUrl) ? tab.pendingUrl : tab.url) || '';
  if (isLockPage(tab.url) && (!tab.pendingUrl || isLockPage(tab.pendingUrl))) return;
  await within(rememberTarget(tab.id, url).catch(() => {}), 500); // restore is nice to have; covering is not
  if (withCover && /^https?:/.test(tab.url || url)) { // cover what is committed (visible), not the pending target
    // A page frozen by a dialog never answers: do not let it stall the lock.
    await within(chrome.scripting.executeScript({ target: { tabId: tab.id }, func: installCover, args: [COVER_ID, t('lockTitle')] }).catch(() => {}), 800);
  }
  await within(chrome.tabs.update(tab.id, { url: lockBase() }).catch(() => {}), 1500);
}
async function coverAll() {
  try {
    const tabs = await chrome.tabs.query({});
    await Promise.allSettled(tabs.map((tab) => coverTab(tab, { withCover: true })));
  } finally {
    // A "Leave site?" dialog can hold a navigation: check again, the cover stays meanwhile.
    setTimeout(() => sweepIfLocked().catch(() => {}), 2500);
  }
}
/** Covers every tab whose *committed* page is not the lock page. */
async function sweepIfLocked() {
  if (!(await isLocked())) return;
  const tabs = await chrome.tabs.query({});
  await Promise.allSettled(tabs.filter((tab) => !isLockPage(tab.url)).map((tab) => coverTab(tab, { withCover: true })));
}

/**
 * Ends every temporary grant; covers all tabs if the profile lock is on. `onlyIf` is checked
 * inside the queue, against the settings the lock will run on (a save may have come first).
 */
function lockNow(onlyIf) {
  return serial(async () => {
    const cfg = await getCfg();
    if (onlyIf && !(await onlyIf(cfg))) return;
    const sess = await getSess();
    const hadWindow = sess.dlUntil > Date.now();
    revokeSettings();
    await chrome.storage.session.set({ unlocked: false, dlUntil: 0, blurredAt: 0 });
    await Promise.allSettled([setAllowRule(false), refreshBadge(), lockActive(cfg) ? coverAll() : null]);
    chrome.notifications?.clear('dl-blocked');
    if (hadWindow) notify('dl-closed', t('notifyWindowClosedTitle'), t('notifyWindowLockedBody'));
  });
}

/** Checks a PIN with exponential backoff after 5 misses, counted per PIN kind. */
async function attempt(cfg, kind, pin) {
  const rec = pinOf(cfg, kind);
  const f = cfg.failures[kind];
  const now = Date.now();
  if (f.until > now) return { ok: false, wait: Math.ceil((f.until - now) / 1000) };
  if (rec && (await checkPin(rec, pin))) {
    if (f.n || f.until) { cfg.failures[kind] = { n: 0, until: 0 }; await putCfg(cfg); }
    return { ok: true };
  }
  f.n += 1;
  if (f.n >= 5) f.until = Date.now() + Math.min(15 * 60, 30 * 2 ** (f.n - 5)) * 1000;
  await putCfg(cfg);
  return { ok: false, wait: f.until > Date.now() ? Math.ceil((f.until - Date.now()) / 1000) : 0 };
}

function unlock(pin) {
  return serial(async () => {
    const cfg = await getCfg();
    if (!lockActive(cfg)) return { ok: true };
    const r = await attempt(cfg, 'profile', pin);
    if (!r.ok) return r;
    await setAllowRule(true);
    await chrome.storage.session.set({ unlocked: true });
    const { targets } = await getSess();
    // Bounded per tab, so a stalled page cannot hold up a lock queued behind this unlock.
    await Promise.allSettled((await chrome.tabs.query({})).map((tab) => {
      if (isLockPage(tab.pendingUrl || tab.url)) return within(chrome.tabs.update(tab.id, { url: targets[tab.id] || 'chrome://newtab/' }), 1500);
      if (/^https?:/.test(tab.url || '')) return within(chrome.scripting.executeScript({ target: { tabId: tab.id }, func: removeCover, args: [COVER_ID] }), 800);
      return null;
    }));
    await within(editTargets((targets) => { for (const k of Object.keys(targets)) delete targets[k]; }), 1000);
    return { ok: true };
  });
}

// ---------- download guard ----------
/** item: a DownloadItem, or nothing for "would a download be blocked right now". */
async function downloadsBlockedNow(item) {
  try {
    const cfg = await getCfg();
    if (await isLocked(cfg)) return true; // a locked profile never downloads, allow list or not
    if (!cfg.downloads.block) return false;
    if (item && allowListed(cfg.downloads.allow, [item.url, item.finalUrl, item.referrer])) return false;
    if (item && exportUrls.has(item.url)) return false; // the settings page's export, started below
    return (await getSess()).dlUntil <= Date.now();
  } catch {
    return true; // fail closed
  }
}
// One cancellation per download, shared by both listeners.
const inFlight = new Map();
function blockDownload(item) {
  if (!inFlight.has(item.id)) {
    inFlight.set(item.id, cancelDownload(item).finally(() => setTimeout(() => inFlight.delete(item.id), 60000)));
  }
  return inFlight.get(item.id);
}
async function cancelDownload(item) {
  // Only a confirmed 'interrupted' counts as blocked; anything else is reported as unverified.
  let state;
  for (let i = 0; i < 5 && state !== 'interrupted' && state !== 'complete'; i++) {
    if (i) await new Promise((r) => setTimeout(r, 200));
    await chrome.downloads.cancel(item.id).catch(() => {});
    const found = await chrome.downloads.search({ id: item.id }).catch(() => null);
    state = found?.[0]?.state; // undefined: query failed or item unknown -> try again
  }
  if (state !== 'interrupted') { notify('dl-blocked', t('notifyNotStoppedTitle'), t('notifyNotStopped')); return; }
  await chrome.downloads.erase({ id: item.id }).catch(() => {});
  // Generic text: a shared desktop's notification history must not list file names.
  const cfg = await getCfg().catch(() => DEFAULTS);
  const canOpen = cfg.downloads.block && cfg.downloads.windowAllowed && !(await isLocked(cfg).catch(() => true));
  const body = !canOpen ? 'notifyBlockedBody' : cfg.lock.pin ? 'notifyBlockedBodyWindow' : 'notifyBlockedBodyWindowAdmin';
  notify('dl-blocked', t('notifyBlockedTitle'), t(body));
}
chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  let settled = false;
  // An empty suggest() would replace the export's own file name with "Download".
  const name = exportUrls.get(item.url);
  const done = () => { if (!settled) { settled = true; name ? suggest({ filename: name, conflictAction: 'uniquify' }) : suggest(); } };
  downloadsBlockedNow(item).then((block) => (block ? blockDownload(item) : null)).finally(done);
  return true; // suggest() is called asynchronously
});
// Defense in depth: save paths that skip filename determination still create an item.
chrome.downloads.onCreated.addListener(async (item) => {
  if (item.state === 'in_progress' && (await downloadsBlockedNow(item))) await blockDownload(item);
});

function openDownloadWindow(pin) {
  return serial(async () => {
    const cfg = await getCfg();
    if (!cfg.downloads.block || !cfg.downloads.windowAllowed) return { ok: false, error: 'notAllowed' };
    if (await isLocked(cfg)) return { ok: false, error: 'locked' };
    const kind = cfg.lock.pin ? 'profile' : cfg.adminPin ? 'admin' : null;
    if (!kind) return { ok: false, error: 'notAllowed' };
    const r = await attempt(cfg, kind, pin);
    if (!r.ok) return r;
    const until = Date.now() + cfg.downloads.windowMin * 60 * 1000;
    await chrome.storage.session.set({ dlUntil: until });
    await chrome.alarms.create('dl-tick', { periodInMinutes: 0.5 });
    await refreshBadge();
    return { ok: true, until };
  });
}
function closeDownloadWindow() {
  return serial(async () => {
    await chrome.storage.session.set({ dlUntil: 0 });
    await refreshBadge();
    return { ok: true };
  });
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

// Every call shows the notification again (creating with an existing id would only update it
// silently, e.g. on the second blocked download); clearing first keeps one entry in the history.
function notify(id, title, message) {
  if (!chrome.notifications) return;
  const opts = { type: 'basic', iconUrl: 'icons/icon-128.png', title, message, priority: 0 };
  chrome.notifications.clear(id, () => {
    void chrome.runtime.lastError;
    chrome.notifications.create(id, opts, () => void chrome.runtime.lastError);
  });
}

// ---------- inactivity ----------
// A new idle time starts over: a wait scheduled for the old one ("idle-long") must not outlive it.
async function applyIdleTime(cfg, before) {
  chrome.idle.setDetectionInterval(detectionSecs(cfg.lock.idleMin));
  if (cfg.lock.idleMin !== before) await chrome.alarms.clear('idle-long');
}
// The exact choice only: '', '  ' or false must not turn into 0 (= never).
const choiceOf = (list, v) => list.find((c) => v === c || v === String(c));
async function checkInactivity() {
  const cfg = await getCfg();
  const sess = await getSess();
  const settingsOpen = [...settingsGrants.values()].some((g) => g.until > Date.now());
  const grantOpen = (lockActive(cfg) && sess.unlocked) || sess.dlUntil > Date.now() || settingsOpen;
  if (grantOpen && cfg.lock.idleMin && sess.blurredAt && Date.now() - sess.blurredAt >= cfg.lock.idleMin * 60 * 1000) await lockNow();
}
chrome.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    const { blurredAt } = await getSess();
    if (!blurredAt) await chrome.storage.session.set({ blurredAt: Date.now() });
    await chrome.alarms.create('focus-check', { periodInMinutes: 0.5 });
  } else {
    await checkInactivity();
    await chrome.storage.session.set({ blurredAt: 0 });
    await chrome.alarms.clear('focus-check');
    if (await isLocked()) await sweepIfLocked();
  }
});
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'focus-check') return checkInactivity();
  // Still idle since chrome.idle reported it (an "active" in between cleared this alarm).
  if (alarm.name === 'idle-long') {
    return lockNow(async (cfg) => cfg.lock.idleMin > IDLE_API_MAX_MIN && (await chrome.idle.queryState(IDLE_API_MAX_MIN * 60)) !== 'active');
  }
  if (alarm.name !== 'dl-tick') return;
  await serial(async () => {
    const { dlUntil } = await getSess();
    if (dlUntil && dlUntil <= Date.now()) {
      await chrome.storage.session.set({ dlUntil: 0 });
      notify('dl-closed', t('notifyWindowClosedTitle'), t('notifyWindowClosedBody'));
    }
    await refreshBadge();
  });
});

// ---------- settings ----------
// documentId of a settings page -> { port, until, rev }. Lives in memory on purpose: a
// worker restart ends every grant. `rev` is the guard PIN record the grant was made for:
// a new, changed or removed guard PIN invalidates every grant made before it.
const settingsGrants = new Map();
const OPTIONS_URL = () => chrome.runtime.getURL('pages/options.html');
chrome.runtime.onConnect.addListener((port) => {
  const doc = port.sender?.documentId;
  if (port.name !== 'settings' || port.sender?.id !== chrome.runtime.id || !doc || !port.sender.url?.startsWith(OPTIONS_URL())) return;
  settingsGrants.set(doc, { port, until: 0 });
  port.onMessage.addListener(() => {}); // keep-alive pings
  port.onDisconnect.addListener(() => settingsGrants.delete(doc));
});
const grantOf = (sender) => (sender?.documentId ? settingsGrants.get(sender.documentId) : null);
const fromSettingsPage = (sender) => !!sender?.url?.startsWith(chrome.runtime.getURL('pages/options.html'));
// Salt + hash identify a PIN record (storage returns keys re-ordered, so no JSON compare).
const guardRev = (cfg) => { const r = pinOf(cfg, guardKind(cfg)); return r ? `${guardKind(cfg)}:${r.salt}:${r.hash}` : ''; };
function liveUntil(cfg, sender) {
  const g = grantOf(sender);
  return g && g.rev === guardRev(cfg) && g.until > Date.now() ? g.until : 0;
}
function settingsOpenFor(cfg, sender) {
  return !guardKind(cfg) || liveUntil(cfg, sender) > 0;
}
// Ends every grant but keeps the pages connected, so they can ask for the PIN again.
function revokeSettings() { for (const g of settingsGrants.values()) g.until = 0; }
function grantSettings(sender, cfg) {
  const g = grantOf(sender);
  if (g) { g.until = Date.now() + SETTINGS_TTL_MS; g.rev = guardRev(cfg); }
  return g?.until || 0;
}

async function status(sender) {
  // The change id first: a save writes the settings, then the id, so an id read before the
  // settings is never newer than them (at worst older, and a stale link then asks instead).
  const cid = await changeId();
  const cfg = await getCfg();
  const sess = await getSess();
  const now = Date.now();
  const wait = (k) => (cfg.failures[k].until > now ? Math.ceil((cfg.failures[k].until - now) / 1000) : 0);
  const kind = guardKind(cfg);
  return {
    label: cfg.label,
    lock: { enabled: cfg.lock.enabled, hasPin: !!cfg.lock.pin, idleMin: cfg.lock.idleMin, locked: lockActive(cfg) && !sess.unlocked },
    adminPin: !!cfg.adminPin,
    // Opaque PIN revisions (a slice of the random salt, never the hash) for stale-save checks.
    pinRev: { profile: cfg.lock.pin?.salt.slice(0, 8) || '', admin: cfg.adminPin?.salt.slice(0, 8) || '' },
    // The full allow list (paths, queries) only goes to an open settings page; the popup gets host names.
    downloads: { ...cfg.downloads, allow: settingsOpenFor(cfg, sender) && fromSettingsPage(sender) ? cfg.downloads.allow : [], allowHosts: hostsOf(cfg.downloads.allow), openUntil: sess.dlUntil > now ? sess.dlUntil : 0 },
    settings: { guard: kind, open: settingsOpenFor(cfg, sender), until: kind ? liveUntil(cfg, sender) : 0 },
    lockoutSecs: { profile: wait('profile'), admin: wait('admin') },
    changeId: cid,
  };
}

function openSettings(pin, sender) {
  return serial(async () => {
    if (!grantOf(sender)) return { ok: false, error: 'settingsLocked' }; // only a live settings page
    const cfg = await getCfg();
    const kind = guardKind(cfg);
    if (kind) {
      const r = await attempt(cfg, kind, pin);
      if (!r.ok) return r;
    }
    grantSettings(sender, cfg);
    return { ok: true };
  });
}

// apply: a checked setup (lib/setup.js) that replaces every setting at once, with its name
// (managed setups) for the record. Without it, p is a page's patch of changed fields.
// A new random id on every saved change and every reset (kept outside cfg, which a reset
// deletes). A setup link notes it when it arrives; an automatic apply carries it back and is
// refused if anything changed in between, so a link waiting in another tab cannot undo it.
const changeId = async () => (await chrome.storage.local.get('changeId')).changeId || '';
const bumpChange = () => chrome.storage.local.set({ changeId: crypto.randomUUID() });

function saveSettings(p, sender, apply = null) {
  return serial(async () => {
    const cfg = await getCfg();
    if (!settingsOpenFor(cfg, sender)) return { ok: false, error: 'settingsLocked' };
    if (await isLocked(cfg)) return { ok: false, error: 'locked' };
    const wasActive = lockActive(cfg);
    const idleBefore = cfg.lock.idleMin;
    const hadGuard = !!guardKind(cfg);
    const guardBefore = guardRev(cfg);
    const mine = liveUntil(cfg, sender);

    // Optimistic check: the page sends the saved values its changes started from.
    const current = {
      label: cfg.label, lockEnabled: cfg.lock.enabled, idleMin: String(cfg.lock.idleMin),
      blockDownloads: cfg.downloads.block, windowAllowed: cfg.downloads.windowAllowed, windowMin: String(cfg.downloads.windowMin),
      allowList: cfg.downloads.allow.join('\n'),
      profilePinRev: cfg.lock.pin?.salt.slice(0, 8) || '', adminPinRev: cfg.adminPin?.salt.slice(0, 8) || '',
    };
    for (const [k, v] of Object.entries(p.expect || {})) if (k in current && current[k] !== v) return { ok: false, error: 'conflict' };
    if (typeof apply?.ifChange === 'string' && apply.ifChange !== (await changeId())) return { ok: false, error: 'setupStale' };

    if (apply) {
      const s = apply.setup;
      const pinOf = async (x) => (!x ? null : x.record || (await makePin(x.plain)));
      cfg.label = s.label;
      cfg.lock = { enabled: s.lockEnabled, pin: await pinOf(s.profilePin), idleMin: s.idleMin };
      cfg.adminPin = await pinOf(s.adminPin);
      cfg.downloads = { block: s.blockDownloads, windowAllowed: s.windowAllowed, windowMin: s.windowMin, allow: s.allowList };
      cfg.setup = { name: apply.name || '', source: apply.source, file: apply.file || '', at: Date.now() };
      p = {};
    }

    if (typeof p.label === 'string') cfg.label = p.label.trim().slice(0, 40);
    if (p.newProfilePin != null) {
      if (!PIN_RE.test(String(p.newProfilePin))) return { ok: false, error: 'pinFormatProfile' };
      cfg.lock.pin = await makePin(p.newProfilePin);
    }
    if (p.removeProfilePin) { cfg.lock.pin = null; cfg.lock.enabled = false; }
    if (p.newAdminPin != null) {
      if (!PIN_RE.test(String(p.newAdminPin))) return { ok: false, error: 'pinFormatAdmin' };
      cfg.adminPin = await makePin(p.newAdminPin);
    }
    if (p.removeAdminPin) cfg.adminPin = null;
    if (typeof p.lockEnabled === 'boolean') cfg.lock.enabled = p.lockEnabled;
    const idle = choiceOf(IDLE_CHOICES, p.idleMin);
    if (idle !== undefined) cfg.lock.idleMin = idle;
    if (typeof p.blockDownloads === 'boolean') cfg.downloads.block = p.blockDownloads;
    if (typeof p.windowAllowed === 'boolean') cfg.downloads.windowAllowed = p.windowAllowed;
    const win = choiceOf(WINDOW_CHOICES, p.windowMin);
    if (win !== undefined) cfg.downloads.windowMin = win;
    if (typeof p.allowList === 'string') {
      const parsed = parseList(p.allowList);
      if (parsed.badLine) return { ok: false, error: parsed.reason === 'full' ? 'allowListFull' : 'allowListLine', line: parsed.badLine };
      cfg.downloads.allow = parsed.entries;
    }

    if (cfg.lock.enabled && !cfg.lock.pin) return { ok: false, error: 'needProfilePin' };
    if (cfg.downloads.block && !guardKind(cfg)) return { ok: false, error: 'needGuardPin' };
    if (!cfg.downloads.block) cfg.downloads.windowAllowed = false;

    await putCfg(cfg);
    await bumpChange();
    // A new or changed guard PIN ends every other page's access at once (their grants carry
    // the old revision anyway); the page that made the change keeps going, and so does the
    // author of the very first guard PIN.
    if (guardRev(cfg) !== guardBefore) {
      revokeSettings();
      if (guardKind(cfg) && (mine || !hadGuard)) grantSettings(sender, cfg);
    }
    const active = lockActive(cfg);
    await setRedirectRule(active);
    await applyIdleTime(cfg, idleBefore);
    if (active && !wasActive) { // the person who just turned it on stays in
      await setAllowRule(true);
      await chrome.storage.session.set({ unlocked: true });
    }
    const sess = await getSess();
    if (!cfg.downloads.block || !cfg.downloads.windowAllowed) await chrome.storage.session.set({ dlUntil: 0 });
    else if (sess.dlUntil) await chrome.storage.session.set({ dlUntil: Math.min(sess.dlUntil, Date.now() + cfg.downloads.windowMin * 60 * 1000) });
    await refreshBadge();
    return { ok: true, status: await status(sender) };
  });
}

// Setups the admin wrote into the extension's managed storage (policy).
async function managedSetups() {
  try { return (await chrome.storage.managed.get('profiles')).profiles || {}; } catch { return {}; }
}
async function setupInfo(sender) {
  const cfg = await getCfg();
  if (!settingsOpenFor(cfg, sender) || !fromSettingsPage(sender)) return { ok: false, error: 'settingsLocked' };
  return { ok: true, names: Object.keys(await managedSetups()), applied: cfg.setup || null };
}
async function applySetup(m, sender) {
  if (!fromSettingsPage(sender)) return { ok: false, error: 'settingsLocked' };
  let name = typeof m.label === 'string' ? m.label.slice(0, 80) : '', spec = m.spec, source = 'file';
  const file = typeof m.file === 'string' ? m.file.slice(0, 120) : '';
  if (typeof m.name === 'string') {
    source = 'admin';
    const all = await managedSetups();
    if (!Object.hasOwn(all, m.name)) return { ok: false, error: 'setupUnknown' };
    name = m.name;
    spec = all[m.name];
  }
  const c = checkSetup(spec);
  if (!c.ok) return { ok: false, error: 'setupInvalid', field: c.field, line: c.line };
  const ifChange = typeof m.ifChange === 'string' ? m.ifChange : null; // only for an automatic apply
  return saveSettings({}, sender, { name, source, file: source === 'file' ? file : '', setup: c.setup, ifChange });
}
// The export file is saved by the worker itself, from a one-time data: URL that the download
// guard lets through (the guard would otherwise cancel it like any other download).
const exportUrls = new Map(); // url -> file name
async function exportSettings(m, sender) {
  const cfg = await getCfg();
  if (!settingsOpenFor(cfg, sender) || !fromSettingsPage(sender)) return { ok: false, error: 'settingsLocked' };
  const profile = exportSetup(cfg);
  if (!m.save) return { ok: true, profile };
  const json = JSON.stringify({ format: FILE_FORMAT, version: 1, exported: new Date().toISOString(), profile }, null, 2);
  const nonce = crypto.randomUUID();
  const url = `data:application/json;charset=utf-8;nonce=${nonce},` + encodeURIComponent(json);
  const slug = (cfg.label || '').normalize('NFKD').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'profil';
  const filename = `profile-lock-${slug}.json`;
  exportUrls.set(url, filename);
  setTimeout(() => exportUrls.delete(url), 120000);
  try {
    const id = await chrome.downloads.download({ url, filename, saveAs: m.saveAs !== false });
    return { ok: true, id };
  } catch {
    exportUrls.delete(url);
    return { ok: false, error: 'export' };
  }
}

function resetAll(sender) {
  return serial(async () => {
    const cfg = await getCfg();
    if (!settingsOpenFor(cfg, sender)) return { ok: false, error: 'settingsLocked' };
    if (await isLocked(cfg)) return { ok: false, error: 'locked' };
    await chrome.storage.local.remove('cfg');
    await bumpChange();
    revokeSettings();
    await chrome.storage.session.set({ unlocked: false, dlUntil: 0, targets: {} });
    await setRedirectRule(false);
    await setAllowRule(false);
    await applyIdleTime(await getCfg());
    await refreshBadge();
    return { ok: true, status: await status(sender) };
  });
}

// ---------- events ----------
async function init(reason) {
  const cfg = await getCfg();
  // Covering comes first and does not depend on the rule or badge succeeding.
  await Promise.allSettled([sweepIfLocked(), setRedirectRule(lockActive(cfg)), refreshBadge()]);
  await applyIdleTime(cfg);
  // The setup script opens "options.html?setup=<name>" in each profile; when that profile
  // had not installed the extension yet, the tab shows an error. Load it again now.
  const setupUrl = chrome.runtime.getURL('pages/options.html?setup=');
  for (const t of await chrome.tabs.query({}).catch(() => [])) {
    if (t.url?.startsWith(setupUrl)) chrome.tabs.reload(t.id).catch(() => {});
  }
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
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  if (!(await isLocked())) return;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (tab && !isLockPage(tab.url)) await coverTab(tab, { withCover: true }); // what is visible counts
});
chrome.tabs.onRemoved.addListener((tabId) => editTargets((targets) => (tabId in targets ? void delete targets[tabId] : false)));
// Brave keeps a profile loaded while other profiles run: closing its last window must lock.
chrome.windows.onRemoved.addListener(async () => {
  if ((await chrome.windows.getAll()).length === 0) await lockNow();
});
chrome.idle.onStateChanged.addListener(async (state) => {
  const step = idleStep(state, (await getCfg()).lock.idleMin);
  if (step.clear) await chrome.alarms.clear('idle-long');
  else if (step.lock) await lockNow();
  else if (step.waitMin) await chrome.alarms.create('idle-long', { delayInMinutes: step.waitMin });
});
chrome.commands.onCommand.addListener((cmd) => { if (cmd === 'lock-now') lockNow(); });

/** The lock page hands over the address a DNR redirect passed in its fragment. */
async function stash(sender, url) {
  if (!sender.tab || !(await isLocked()) || !/^https?:\/\//.test(url || '')) return { ok: true };
  await rememberTarget(sender.tab.id, url);
  return { ok: true };
}

const HANDLERS = {
  status: (_m, sender) => status(sender),
  unlock: (m) => unlock(m.pin),
  lock: () => lockNow().then(() => ({ ok: true })),
  stash: (m, sender) => stash(sender, m.url),
  openDownloads: (m) => openDownloadWindow(m.pin),
  closeDownloads: () => closeDownloadWindow(),
  openSettings: (m, sender) => openSettings(m.pin, sender),
  closeSettings: (_m, sender) => serial(async () => { const g = grantOf(sender); if (g) g.until = 0; return { ok: true }; }),
  saveSettings: (m, sender) => saveSettings(m.patch || {}, sender),
  reset: (_m, sender) => resetAll(sender),
  setupInfo: (_m, sender) => setupInfo(sender),
  applySetup: (m, sender) => applySetup(m, sender),
  exportSettings: (m, sender) => exportSettings(m, sender),
};
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  // Only this extension's own pages may talk to the worker.
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL(''))) return;
  const run = HANDLERS[msg?.type];
  if (!run) return;
  run(msg, sender).then(reply, (e) => reply({ ok: false, error: String(e?.message || e) }));
  return true;
});
