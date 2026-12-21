import { localize, send, t, fmtTime, uiLang } from '../lib/i18n.js';
import { pinForm } from '../lib/pinfield.js';
import { IDLE_CHOICES as IDLE, WINDOW_CHOICES as WINDOW, readSetupFile } from '../lib/setup.js';

localize();
const $ = (id) => document.getElementById(id);
const duration = (m) => (m === 0 ? t('idleNever') : m >= 60 ? t('hours', [String(m / 60)]) : t('minutes', [String(m)]));
const fill = (sel, values) => sel.replaceChildren(...values.map((v) => new Option(duration(v), String(v))));
fill($('idleMin'), IDLE);
fill($('windowMin'), WINDOW);
$('legalVersion').textContent = 'v' + chrome.runtime.getManifest().version;

// "?setup=<name>": opened by scripts/profile-lock-setup.ps1. Moved out of the address at once
// into this tab's session storage, which survives the lock page (a locked profile shows it
// first and brings this page back after the PIN), and handled when the settings are open.
{
  const q = new URLSearchParams(location.search).get('setup');
  if (q !== null) {
    for (const k of ['pendingSaved', 'pendingRev', 'pendingUntil', 'pendingAsk', 'confirmLink', 'confirmRev']) sessionStorage.removeItem(k);
    sessionStorage.setItem('pendingSetup', q);
    history.replaceState(null, '', location.pathname);
  }
  // A link's confirmation that was open when the page went away (the profile locked, a reload)
  // comes back as a link that asks again.
  const c = sessionStorage.getItem('confirmLink');
  if (c !== null && sessionStorage.getItem('pendingSetup') === null) {
    sessionStorage.setItem('pendingSetup', c);
    sessionStorage.setItem('pendingRev', sessionStorage.getItem('confirmRev') ?? '');
    sessionStorage.setItem('pendingAsk', '1');
  }
  sessionStorage.removeItem('confirmLink'); sessionStorage.removeItem('confirmRev');
}
let pendingSetup = sessionStorage.getItem('pendingSetup');
function donePending() { pendingSetup = null; for (const k of ['pendingSetup', 'pendingSaved', 'pendingRev', 'pendingUntil', 'pendingAsk']) sessionStorage.removeItem(k); }

// The worker grants settings to this page only while this port is open: closing or
// reloading the tab ends the grant. Pings keep the worker awake while the page is open.
let port;
function connect() {
  port = chrome.runtime.connect({ name: 'settings' });
  port.onDisconnect.addListener(() => setTimeout(() => { connect(); refresh(); }, 200));
}
connect();
setInterval(() => port?.postMessage('ping'), 20000);

const errText = (e) => t('err' + e[0].toUpperCase() + e.slice(1));
// Errors by default; kind 'info' for a notice that is no error (next step, hint).
const say = (text, kind = '') => { $('msg').textContent = text; $('msg').className = 'msg' + (kind ? ' is-' + kind : ''); };
function setState(kind) {
  $('state').className = 'state' + (kind === 'dirty' ? ' is-dirty' : kind === 'ok' ? ' is-ok' : '');
  $('state').textContent = kind === 'dirty' ? t('dirty') : kind === 'ok' ? t('saved') : t('clean');
}

// ---------- form <-> draft ----------
const FIELDS = { label: 'value', lockEnabled: 'checked', idleMin: 'value', blockDownloads: 'checked', windowAllowed: 'checked', windowMin: 'value', allowList: 'value' };
const TEXT = new Set(['label', 'allowList']);
const staged = { removeProfilePin: false, removeAdminPin: false };
let lockBeforeRemove = false;
function readFields() {
  const d = {};
  for (const [id, prop] of Object.entries(FIELDS)) d[id] = $(id)[prop];
  if (staged.removeProfilePin) d.lockEnabled = lockBeforeRemove;
  return d;
}
// A draft keeps only the fields this page changed, with the saved value they started from.
function readDraft() {
  const now = readFields();
  const d = {};
  for (const id of Object.keys(FIELDS)) if (now[id] !== base[id]) d[id] = { from: base[id], to: now[id] };
  return d;
}
// Re-applied only where nobody else saved a different value in the meantime; staged PIN
// removals are never brought back (they need a fresh decision).
function applyDraft(d) {
  let any = false;
  for (const [id, { from, to }] of Object.entries(d)) {
    if ($(id)[FIELDS[id]] !== from) continue;
    $(id)[FIELDS[id]] = to;
    any = true;
  }
  // The list only counts with the download block on: never bring back an edit for a list
  // that is now switched off (another tab may have turned the block off meanwhile).
  if (!$('blockDownloads').checked) $('allowList').value = base.allowList;
  syncEnabled();
  return any;
}
let base = {};
let pinRev = { profile: '', admin: '' };
let dirty = false;
let draft = null; // survives an expired or revoked grant; PIN fields never do

// ---------- render ----------
let shownOpen = null;
let shownGuard = null;
let shownChange = ''; // the settings' change id the form shows (see askFresh)
let gateSeen = false; // this page showed the PIN gate since the settings were last open
let expiry = 0;
async function refresh() {
  const s = await send({ type: 'status' }).catch(() => null);
  if (s && (s.settings.open !== shownOpen || s.settings.guard !== shownGuard)) render(s);
}
async function render(s) {
  const state = s ?? (await send({ type: 'status' }));
  // The settings as they were when the link arrived: an automatic apply is refused if they
  // changed since (a save or reset here or in another tab).
  if (pendingSetup !== null && state && sessionStorage.getItem('pendingRev') === null) sessionStorage.setItem('pendingRev', state.changeId ?? '');
  const open = state.settings.open;
  const guardChanged = shownGuard !== null && shownGuard !== state.settings.guard;
  // Access ended or its PIN changed (e.g. a reset in another tab): unsaved field edits come
  // back on top of the new saved values; typed PINs never do (they were meant for the old state).
  if (shownOpen && dirty && (!open || guardChanged)) {
    draft = { changes: readDraft(), pinCleared: !!($('profilePin').value || $('adminPin').value) };
  }
  // Any re-render takes the saved PIN state as it is now: a typed PIN left in the field would
  // be saved later against it.
  if (open && ($('profilePin').value || $('adminPin').value)) {
    $('profilePin').value = ''; $('adminPin').value = '';
    if (!draft) draft = { changes: {}, pinCleared: true };
    else draft.pinCleared = true;
  }
  shownOpen = open;
  shownGuard = state.settings.guard;
  $('gate').hidden = open;
  $('settings').hidden = !open;
  clearTimeout(expiry);
  disarmReset();
  // A PIN gate (expired access, a PIN changed elsewhere) does not cancel a link's confirmation:
  // the link asks again after sign-in. Only Abbrechen cancels it.
  if (!open && confirmLink) restorePending(confirmLink, confirmRev);
  // An open confirmation stays across an ordinary re-render (e.g. Save); its text follows.
  if (!open) closeConfirm();
  if (!open) gateSeen = true;
  else if (gateSeen) {
    gateSeen = false;
    if (pendingSetup !== null) sessionStorage.removeItem('pendingUntil'); // a fresh wait after sign-in
  }
  if (!open) {
    for (const id of ['profilePin', 'adminPin']) $(id).value = '';
    const admin = state.settings.guard === 'admin';
    $('gateSub').textContent = admin ? t('setGateAdmin') : t('setGateProfile');
    $('gatePin').placeholder = $('gatePinLabel').textContent = admin ? t('pinAdmin') : t('pinProfile');
    if (guardChanged) gate.reset(); // the old PIN kind's wait and input do not apply
    const wait = state.lockoutSecs[admin ? 'admin' : 'profile'];
    if (wait) gate.wait(wait);
    $('gatePin').focus();
    return;
  }
  for (const k of Object.keys(staged)) stage(k, false); // before the saved values go in
  for (const id of ['profilePin', 'adminPin', 'allowList']) clearInvalid(id); // old errors go with the old values
  say(''); // a draft or PIN notice below may set a fresh one
  $('setSub').textContent = state.label ? t('setSubNamed', [state.label]) : t('setSub');
  $('grant').hidden = !state.settings.until;
  if (state.settings.until) {
    $('grant').textContent = t('settingsOpenUntil', [fmtTime(state.settings.until)]);
    expiry = setTimeout(() => { $('gateMsg').textContent = t('errSettingsLocked'); refresh(); }, state.settings.until - Date.now() + 500);
  }
  $('lockEnabled').checked = state.lock.enabled;
  $('label').value = state.label;
  $('idleMin').value = String(state.lock.idleMin);
  $('profilePinDesc').textContent = state.lock.hasPin ? t('cardProfilePinDescSet') : t('cardProfilePinDescNone');
  $('profilePin').placeholder = state.lock.hasPin ? '••••' : '';
  $('removeProfilePin').hidden = !state.lock.hasPin;
  $('blockDownloads').checked = state.downloads.block;
  $('windowAllowed').checked = state.downloads.windowAllowed;
  $('windowMin').value = String(state.downloads.windowMin);
  $('allowList').value = state.downloads.allow.join('\n');
  $('adminPinDesc').textContent = state.adminPin ? t('cardAdminDescSet') : t('cardAdminDescNone');
  $('adminPin').placeholder = state.adminPin ? '••••' : '';
  $('removeAdminPin').hidden = !state.adminPin;
  $('closeSettings').hidden = !state.settings.guard;
  syncEnabled();
  dirty = false;
  setState('clean');
  base = readFields();
  pinRev = state.pinRev;
  shownChange = state.changeId ?? '';
  const d = draft;
  draft = null; // consumed once, whatever happens next
  if (d) {
    applyDraft(d.changes);
    recomputeDirty();
    if (d.pinCleared) say(t('pinReenter'), 'info');
  }
  if (!$('setupConfirm').hidden) confirmText();
  await loadSetups(state); // last: applying a setup renders the page again
}
function syncEnabled() {
  const block = $('blockDownloads').checked;
  $('windowAllowed').disabled = !block;
  $('windowCard').classList.toggle('is-disabled', !block);
  const win = block && $('windowAllowed').checked;
  $('windowMin').disabled = !win;
  $('windowMinCard').classList.toggle('is-disabled', !win);
  $('allowList').disabled = !block;
  $('allowCard').classList.toggle('is-disabled', !block);
}
$('blockDownloads').addEventListener('change', () => {
  // Turning the guard off drops unsaved list edits: a disabled field must not hold an error.
  if (!$('blockDownloads').checked && $('allowList').value !== base.allowList) {
    $('allowList').value = base.allowList;
    clearInvalid('allowList');
    recomputeDirty();
  }
  syncEnabled();
});
$('windowAllowed').addEventListener('change', syncEnabled);
// Dirty = differs from what is saved (so undoing the only change makes the page clean again).
function recomputeDirty() {
  const now = readFields();
  dirty = Object.keys(FIELDS).some((id) => now[id] !== base[id]) || Object.values(staged).some(Boolean) || !!($('profilePin').value || $('adminPin').value);
  setState(dirty ? 'dirty' : 'clean');
  if (!$('setupConfirm').hidden) confirmText(); // typing and staged PIN removals alike
}
$('settings').addEventListener('input', () => { recomputeDirty(); say(''); });
window.addEventListener('focus', refresh);

// Removing a PIN is staged until Save, like every other change on this page.
function stage(key, on) {
  staged[key] = on;
  const profile = key === 'removeProfilePin';
  $(key).textContent = on ? t(profile ? 'undoRemoveProfilePin' : 'undoRemoveAdminPin') : t(key);
  $(key).setAttribute('aria-describedby', key + 'Note');
  $(key + 'Note').hidden = !on;
  $(profile ? 'profilePin' : 'adminPin').disabled = on;
  if (profile) { // the lock cannot stay on without a profile PIN: show that before saving
    if (on) { lockBeforeRemove = $('lockEnabled').checked; $('lockEnabled').checked = false; }
    else if ($('lockEnabled').disabled) $('lockEnabled').checked = lockBeforeRemove;
    $('lockEnabled').disabled = on;
  }
}
for (const key of Object.keys(staged)) $(key).onclick = () => { stage(key, !staged[key]); recomputeDirty(); };

$('save').onclick = async () => {
  // Only what this page changed, with the value it started from: the worker refuses the save
  // if another settings tab saved something else in the meantime.
  const now = readFields();
  const patch = { expect: {} };
  // A switch only means something with the one it depends on: expect those unchanged too.
  const DEPENDS = { windowAllowed: ['blockDownloads'], windowMin: ['blockDownloads', 'windowAllowed'], allowList: ['blockDownloads'], lockEnabled: [] };
  for (const id of Object.keys(FIELDS)) {
    if (now[id] === base[id]) continue;
    if (id === 'allowList' && !now.blockDownloads) continue; // a switched-off list is not saved
    patch[id] = now[id]; // selects send their value string; the worker accepts only an exact choice
    patch.expect[id] = base[id];
    for (const dep of DEPENDS[id] || []) patch.expect[dep] = base[dep];
  }
  if (staged.removeProfilePin) { patch.removeProfilePin = true; patch.lockEnabled = false; patch.expect.lockEnabled = base.lockEnabled; }
  else if ($('profilePin').value) patch.newProfilePin = $('profilePin').value;
  if (staged.removeAdminPin) patch.removeAdminPin = true;
  else if ($('adminPin').value) patch.newAdminPin = $('adminPin').value;
  if (patch.removeProfilePin || patch.newProfilePin != null || 'lockEnabled' in patch) patch.expect.profilePinRev = pinRev.profile;
  if (patch.removeAdminPin || patch.newAdminPin != null) patch.expect.adminPinRev = pinRev.admin;
  $('save').disabled = true;
  setupSay(''); // a setup result no longer describes the fields after an ordinary save
  const r = await send({ type: 'saveSettings', patch }).catch(() => ({ ok: false, error: 'disconnected' })).finally(() => { $('save').disabled = false; });
  for (const id of ['profilePin', 'adminPin', 'allowList']) clearInvalid(id);
  if (r.ok) {
    say('');
    $('profilePin').value = ''; $('adminPin').value = ''; dirty = false; // saved: nothing to carry over
    if (pendingSetup !== null) sessionStorage.setItem('pendingSaved', '1');
    await render(r.status);
    setState('ok');
    return;
  }
  if (r.error === 'settingsLocked') { $('gateMsg').textContent = t('errSettingsLocked'); return render(); }
  if (r.error === 'conflict') {
    const hadPin = !!($('profilePin').value || $('adminPin').value);
    $('profilePin').value = ''; $('adminPin').value = '';
    await render();
    say(t('errConflict') + (hadPin ? ' ' + t('pinReenterConflict') : ''));
    return;
  }
  say(r.error === 'allowListLine' ? t('errAllowListLine', [String(r.line)]) : r.error === 'allowListFull' ? t('errAllowListFull', [String(r.line)]) : errText(r.error));
  const field = { pinFormatProfile: 'profilePin', pinFormatAdmin: 'adminPin', needProfilePin: 'profilePin', allowListLine: 'allowList', allowListFull: 'allowList' }[r.error];
  if (field) { markInvalid(field); $(field).focus(); }
};
// The error message joins a field's own description while the error lasts, and leaves with it.
function markInvalid(id) {
  const el = $(id);
  if (!el.dataset.desc) el.dataset.desc = el.getAttribute('aria-describedby') || '';
  el.setAttribute('aria-invalid', 'true');
  el.setAttribute('aria-describedby', (el.dataset.desc + ' msg').trim());
}
function clearInvalid(id) {
  const el = $(id);
  el.removeAttribute('aria-invalid');
  if (el.dataset.desc !== undefined) { el.dataset.desc ? el.setAttribute('aria-describedby', el.dataset.desc) : el.removeAttribute('aria-describedby'); delete el.dataset.desc; }
}
for (const id of ['profilePin', 'adminPin', 'allowList']) $(id).addEventListener('input', () => clearInvalid(id));

$('closeSettings').onclick = async () => { await send({ type: 'closeSettings' }); say(''); $('gateMsg').textContent = ''; dirty = false; render(); };

const gate = pinForm({
  form: $('gateForm'), input: $('gatePin'), msg: $('gateMsg'),
  submit: (pin) => send({ type: 'openSettings', pin }),
  errorText: (r) => (r?.error === 'settingsLocked' ? t('errDisconnected') : r?.error ? errText(r.error) : t('wrongPin')),
  onOk: () => render(),
});

// Two-step remove instead of a native confirm() dialog. Acts at once, without Save.
let armed = false;
let armTimer = 0;
function disarmReset() { armed = false; clearTimeout(armTimer); $('reset').textContent = t('reset'); }
$('reset').onclick = async () => {
  if (!armed) { armed = true; $('reset').textContent = t('confirmReset'); armTimer = setTimeout(disarmReset, 5000); return; }
  disarmReset();
  const r = await send({ type: 'reset' }).catch(() => ({ ok: false, error: 'disconnected' }));
  // A reset also ends a waiting setup link: the cleared profile must not pick up its template.
  if (r.ok) { dropPending(); closeConfirm(); $('profilePin').value = ''; $('adminPin').value = ''; draft = null; dirty = false; setupSay(''); await render(r.status); setState('ok'); } else say(errText(r.error));
};

// ---------- setup: templates from the administration, import, export ----------
// Feedback stays in the setup card (neutral, errors red); applying acts at once, without Save.
const setupSay = (text, error = false) => { $('setupMsg').textContent = text; $('setupMsg').className = 'msg' + (error ? '' : ' is-info'); };
const fmtWhen = (ms) => new Date(ms).toLocaleString(uiLang(), { dateStyle: 'short', timeStyle: 'short' });
let adminNames = [];
let fileSetups = []; // entries of the last imported file, all checked: [{ name, spec }]
let importSeq = 0; // the newest import; an older one finishing later no longer counts
let loadedNote = null; // { file, text }: the "file loaded" message the newest import showed
let lastState = null;
let waitTimer = 0;

function fillPick() {
  const keep = $('setupPick').value;
  const opts = [new Option(t('setupPickPlaceholder'), '')];
  for (const n of adminNames) opts.push(new Option(t('setupFromAdmin', [n]), 'm:' + n));
  fileSetups.forEach((f, i) => opts.push(new Option(f.name ? t('setupFromFile', [f.name, f.file]) : t('setupFileSingle', [f.file]), 'f:' + i)));
  $('setupPick').replaceChildren(...opts);
  $('setupPick').value = opts.some((o) => o.value === keep) ? keep : '';
  $('setupPickRow').hidden = opts.length === 1;
  syncPick();
}
function syncPick() { $('setupApply').disabled = !$('setupPick').value; }
async function loadSetups(state) {
  lastState = state;
  const info = await send({ type: 'setupInfo' }).catch(() => null);
  // Settings closed meanwhile (e.g. an admin PIN saved in another tab): not "template missing".
  // Show the PIN gate; the waiting link stays and starts a fresh wait after sign-in.
  if (info?.error === 'settingsLocked') { clearTimeout(waitTimer); sessionStorage.removeItem('pendingUntil'); await render(); return; }
  adminNames = info?.ok ? info.names : [];
  fillPick();
  const a = info?.applied;
  $('setupApplied').hidden = !a;
  if (a) {
    $('setupApplied').textContent = a.source === 'admin' ? t('setupHistAdmin', [a.name, fmtWhen(a.at)])
      : a.name ? t('setupHistFileNamed', [a.name, a.file || '?', fmtWhen(a.at)]) : t('setupHistFile', [a.file || '?', fmtWhen(a.at)]);
  }
  if (pendingSetup !== null) await handlePending(state);
}
// The script's link: a profile without any PIN takes the setup at once (it is open to
// everyone anyway), if it arrives within the waiting time and nothing changed meanwhile;
// otherwise, and on a profile with a PIN, the page asks (after the PIN gate).
let pendingShown = false;
// An ordinary save while the link waits: the template then asks first (kept across reloads).
const savedWhileWaiting = () => sessionStorage.getItem('pendingSaved') === '1';
// Keeps a link through a PIN gate; after sign-in it waits afresh.
function restorePending(name, rev) {
  sessionStorage.setItem('pendingSetup', name);
  sessionStorage.setItem('pendingRev', rev);
  sessionStorage.removeItem('pendingUntil');
  sessionStorage.setItem('pendingAsk', '1'); // an interrupted confirmation asks again, never applies by itself
  pendingSetup = name;
}
async function handlePending(state) {
  const name = pendingSetup;
  // The script opened this page for the setup: its outcome is in the card, so bring it into view.
  if (!pendingShown) { pendingShown = true; $('setupCard').scrollIntoView({ block: 'center' }); }
  // The deadline is kept in this tab's session storage, so a reload does not extend it.
  let until = Number(sessionStorage.getItem('pendingUntil')) || 0;
  if (!adminNames.includes(name)) {
    // Brave may not have read the policy yet: wait a little before calling it missing.
    if (!until) { until = Date.now() + 60000; sessionStorage.setItem('pendingUntil', String(until)); }
    if (Date.now() < until) {
      setupSay(t('setupWaiting', [name]));
      clearTimeout(waitTimer);
      waitTimer = setTimeout(() => lastState?.settings.open && loadSetups(lastState), 3000);
      return;
    }
    donePending();
    setupSay(t('errSetupMissing', [name]), true);
    return;
  }
  clearTimeout(waitTimer);
  const saved = savedWhileWaiting(); // read before donePending() clears them
  const rev = sessionStorage.getItem('pendingRev') ?? '';
  // Found only after the deadline (e.g. the PC slept while the page waited): ask, never apply.
  const late = until > 0 && Date.now() > until;
  const mustAsk = sessionStorage.getItem('pendingAsk') === '1';
  donePending();
  setupSay(''); // no longer waiting
  $('setupPick').value = 'm:' + name;
  syncPick();
  // The worker also refuses this automatic apply if the settings changed since the link arrived.
  if (!state.settings.guard && !dirty && !saved && !late && !mustAsk) {
    if ((await applyPicked(rev, name)) !== 'stale') return;
  }
  await askFresh(name, rev, late);
}
chrome.storage.onChanged.addListener((_c, area) => { if (area === 'managed' && lastState?.settings.open) loadSetups(lastState); });

// Every confirmation before a setup replaces the settings starts from the saved settings as
// they are now (another tab may have changed them; unsaved edits here stay on top) and names
// the reason the link did not apply by itself.
async function askFresh(link, rev, late = false) {
  const st = await send({ type: 'status' }).catch(() => null);
  if (!st) return;
  if (!st.settings.open) { if (link) restorePending(link, rev); await render(st); return; }
  // Only an untouched form is refreshed: unsaved input here (fields, typed PINs, staged
  // removals) stays exactly as it is, so Abbrechen keeps it and Save keeps its own checks.
  const behind = st.changeId !== shownChange;
  if (behind && !dirty) await render(st); // also lists the templates again
  else await loadSetups(st);
  // The link's template is gone meanwhile (policy changed): no confirmation for it.
  if (link && !adminNames.includes(link)) { closeConfirm(); setupSay(t('errSetupMissing', [link]), true); return; }
  if (link) {
    $('setupPick').value = 'm:' + link;
    // A file that finished loading just before: its "apply it" note would now point here.
    if (loadedNote && $('setupMsg').textContent === loadedNote.text) setupSay(t('setupFileLoadedPick', [loadedNote.file]));
  }
  syncPick();
  if (!$('setupPick').value) { closeConfirm(); return; }
  confirmLink = link;
  confirmRev = st.changeId; // "Ersetzen" replaces these saved settings, or asks again
  if (link) { sessionStorage.setItem('confirmLink', link); sessionStorage.setItem('confirmRev', st.changeId); }
  const why = [];
  if (late) why.push(t('setupLate'));
  if (st.changeId !== rev) why.push(t('setupChangedMeanwhile'));
  confirmReason = why.join(' ');
  openConfirm();
  $('setupCard').scrollIntoView({ block: 'center' });
}

// The warning about unsaved edits follows the form while the confirmation is open; the reason
// a link did not apply by itself stands in the confirmation, next to its buttons.
let confirmReason = '';
let confirmLink = null; // the link whose setup the open confirmation is for
let confirmRev = ''; // the saved settings' change id the open confirmation is about
function confirmText() {
  const label = $('setupPick').selectedOptions[0]?.text || '';
  // What the form shows, as it is right now (typing, undo and saves change it).
  const moved = shownChange !== confirmRev;
  const form = dirty ? (confirmReason || moved ? t('setupFormNotSaved') : '')
    : moved ? t('setupFormMoved') : confirmReason ? t('setupFormCurrent') : '';
  $('setupConfirmText').textContent = [confirmReason, form, t('setupConfirmText', [label]), dirty ? t('setupConfirmDirty') : ''].filter(Boolean).join(' ');
}
// What the open confirmation is about: the picker value and, for a file, the very entry (a new
// import replaces the entries behind the same "f:0").
let confirmPick = null;
const pickNow = () => { const v = $('setupPick').value; return { value: v, entry: v.startsWith('f:') ? fileSetups[Number(v.slice(2))] : null }; };
const samePick = (a, b) => !!a && !!b && a.value === b.value && a.entry === b.entry;
function openConfirm() {
  confirmPick = pickNow();
  confirmText();
  $('setupConfirm').hidden = false;
  $('setupConfirmText').focus();
}
function closeConfirm() {
  $('setupConfirm').hidden = true; confirmReason = ''; confirmLink = null; confirmRev = ''; confirmPick = null;
  sessionStorage.removeItem('confirmLink'); sessionStorage.removeItem('confirmRev');
}
$('setupPick').addEventListener('change', () => { closeConfirm(); syncPick(); setupSay(''); });
// Choosing a setup by hand ends a link still waiting for its template: a late template must not
// change what this confirmation applies.
function dropPending() { if (pendingSetup !== null) donePending(); clearTimeout(waitTimer); }
$('setupApply').onclick = async () => { if (!$('setupPick').value) return; dropPending(); setupSay(''); await askFresh(null, shownChange); };
$('setupCancel').onclick = () => { closeConfirm(); setupSay(''); $('setupApply').focus(); };
// "Ersetzen" replaces exactly the settings shown: if they changed since, the page shows the new
// ones and asks again.
$('setupDo').onclick = async () => {
  const link = confirmLink, rev = confirmRev;
  // "Ersetzen" applies exactly what the confirmation named: if the selection changed meanwhile
  // (e.g. a file import finished), a link asks again for its own setup, anything else stops.
  if (!samePick(confirmPick, pickNow())) {
    if (link) { await askFresh(link, rev); return; }
    closeConfirm(); setupSay(t('setupPickChanged'), true); return;
  }
  // The saved settings moved since the confirmation opened and the form holds nothing unsaved:
  // show them first.
  if (!dirty && shownChange !== rev) { await askFresh(link, rev); return; }
  if ((await applyPicked(rev, link)) === 'stale') await askFresh(link, rev);
};
// ifChange: the settings' change id this apply is meant for; 'stale' if they changed since.
// link: the setup link behind it, kept through a PIN gate that appears meanwhile.
async function applyPicked(ifChange, link = null) {
  const v = $('setupPick').value;
  if (!v) return;
  const label = $('setupPick').selectedOptions[0]?.text || '';
  const f = fileSetups[Number(v.slice(2))];
  if (v.startsWith('f:') && !f) { closeConfirm(); syncPick(); setupSay(t('setupPickChanged'), true); return; } // its file is gone
  // A file entry carries its own file name: what is shown, confirmed and stored is one source.
  const m = v.startsWith('m:') ? { type: 'applySetup', name: v.slice(2) } : { type: 'applySetup', spec: f.spec, label: f.name || '', file: f.file };
  m.ifChange = ifChange;
  // Whatever was applied replaces a setup link still waiting for its template.
  dropPending();
  $('setupDo').disabled = true;
  const r = await send(m).catch(() => ({ ok: false, error: 'disconnected' }));
  $('setupDo').disabled = false;
  if (r.error === 'setupStale') return 'stale';
  closeConfirm();
  if (r.error === 'settingsLocked') {
    // Settings closed meanwhile (a PIN set or changed elsewhere): show the gate; a link asks
    // again after sign-in.
    if (link) restorePending(link, ifChange);
    await render();
    return 'locked';
  }
  if (!r.ok) {
    setupSay(r.error === 'setupInvalid' ? (r.line ? t('errSetupInvalidLine', [r.field, String(r.line)]) : t('errSetupInvalid', [r.field || '?'])) : errText(r.error), true);
    return;
  }
  // The form's unsaved edits were replaced on purpose: they must not come back as a draft.
  $('profilePin').value = ''; $('adminPin').value = ''; draft = null; dirty = false;
  await render(r.status);
  setState('clean');
  setupSay(t('setupAppliedNow', [label]));
}
// UTF-8, or UTF-16/UTF-32 with a byte order mark (what Windows PowerShell 5.1's Out-File writes
// by default or with -Encoding utf32), as the setup script reads them.
async function fileText(file) {
  const buf = await file.arrayBuffer();
  const b = new Uint8Array(buf);
  const has = (...x) => x.every((v, i) => b[i] === v);
  if (has(0xff, 0xfe, 0, 0) || has(0, 0, 0xfe, 0xff)) {
    const le = b[0] === 0xff, dv = new DataView(buf);
    let s = '';
    try { for (let i = 4; i + 3 < b.length; i += 4) s += String.fromCodePoint(dv.getUint32(i, le)); } catch { return ''; } // not UTF-32 after all: "not valid JSON"
    return s;
  }
  const enc = has(0xff, 0xfe) ? 'utf-16le' : has(0xfe, 0xff) ? 'utf-16be' : 'utf-8';
  return new TextDecoder(enc).decode(buf);
}
$('importBtn').onclick = () => $('importFile').click();
$('importFile').onchange = async () => {
  const file = $('importFile').files[0];
  $('importFile').value = '';
  if (!file) return;
  const seq = ++importSeq;
  // The previous file is dropped at once: nothing of it stays selectable while this one is read.
  // A link's confirmation stays (it is about its own template).
  if (!confirmPick?.value.startsWith('m:')) closeConfirm();
  fileSetups = [];
  fillPick();
  let r;
  try { r = file.size > 1_000_000 ? { ok: false, reason: 'size' } : readSetupFile(await fileText(file)); }
  catch { r = { ok: false, reason: 'read' }; } // e.g. removed media, a share that went away
  if (seq !== importSeq) return; // a newer import started meanwhile: only that one counts
  loadedNote = null;
  if (!r.ok) {
    const msgs = {
      size: () => t('errSetupSize', [file.name]), json: () => t('errSetupJson', [file.name]), format: () => t('errSetupFile'), read: () => t('errSetupRead', [file.name]),
      top: () => t('errSetupTop', [r.field]), empty: () => t('errSetupEmpty'), name: () => t('errSetupName'), duplicate: () => t('errSetupDuplicate', [r.name]),
      invalid: () => (r.line ? t('errSetupEntryLine', [r.name || file.name, r.field, String(r.line)]) : t('errSetupEntry', [r.name || file.name, r.field || '?'])),
    };
    setupSay((msgs[r.reason] || msgs.format)(), true);
    return;
  }
  fileSetups = r.setups.map((x) => ({ ...x, file: file.name }));
  fillPick();
  const linkOpen = !$('setupConfirm').hidden && !!confirmPick?.value.startsWith('m:');
  if (linkOpen) {
    // A link's confirmation is open: it stays on its own template; the file's entries are
    // there to pick afterwards.
    $('setupPick').value = confirmPick.value;
  } else {
    closeConfirm();
    // One entry (an export): select it. Several: the admin picks the one for this profile.
    $('setupPick').value = fileSetups.length === 1 ? 'f:0' : '';
  }
  syncPick();
  setupSay(linkOpen ? t('setupFileLoadedPick', [file.name])
    : fileSetups.length === 1 ? t('setupFileLoadedOne', [file.name]) : t('setupFileLoadedMany', [file.name, String(fileSetups.length)]));
  loadedNote = { file: file.name, text: $('setupMsg').textContent };
  if (!linkOpen) $('setupPick').focus();
};
$('exportBtn').onclick = async () => {
  const r = await send({ type: 'exportSettings', save: true }).catch(() => ({ ok: false, error: 'disconnected' }));
  if (!r.ok) { setupSay(errText(r.error), true); return; }
  setupSay(t('exportStarted') + (dirty ? ' ' + t('exportDirty') : ''));
};

// Keyboard focus scrolls controls clear of the sticky action bar, whatever its height.
new ResizeObserver(([e]) => { document.documentElement.style.scrollPaddingBottom = `${Math.ceil(e.borderBoxSize[0].blockSize) + 16}px`; }).observe($('save').parentElement);

render();
