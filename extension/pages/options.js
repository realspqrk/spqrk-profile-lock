import { localize, send, t, fmtTime } from '../lib/i18n.js';
import { pinForm } from '../lib/pinfield.js';

localize();
const $ = (id) => document.getElementById(id);
const IDLE = [1, 2, 5, 10, 15, 30, 60];
const WINDOW = [5, 10, 15, 30, 60];
const fill = (sel, values) => sel.replaceChildren(...values.map((v) => new Option(t('minutes', [String(v)]), String(v))));
fill($('idleMin'), IDLE);
fill($('windowMin'), WINDOW);
$('version').textContent = 'v' + chrome.runtime.getManifest().version;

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
const say = (text) => { $('msg').textContent = text; };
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
let expiry = 0;
async function refresh() {
  const s = await send({ type: 'status' }).catch(() => null);
  if (s && (s.settings.open !== shownOpen || s.settings.guard !== shownGuard)) render(s);
}
async function render(s) {
  const state = s ?? (await send({ type: 'status' }));
  const open = state.settings.open;
  if (shownOpen && !open && dirty) {
    draft = { changes: readDraft(), pinCleared: !!($('profilePin').value || $('adminPin').value) }; // PINs never kept
  }
  const guardChanged = shownGuard !== null && shownGuard !== state.settings.guard;
  shownOpen = open;
  shownGuard = state.settings.guard;
  $('gate').hidden = open;
  $('settings').hidden = !open;
  clearTimeout(expiry);
  disarmReset();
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
  const d = draft;
  draft = null; // consumed once, whatever happens next
  if (d) {
    applyDraft(d.changes);
    recomputeDirty();
    if (d.pinCleared) say(t('pinReenter'));
  }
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
    patch[id] = FIELDS[id] === 'checked' || TEXT.has(id) ? now[id] : Number(now[id]);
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
  const r = await send({ type: 'saveSettings', patch }).catch(() => ({ ok: false, error: 'disconnected' })).finally(() => { $('save').disabled = false; });
  for (const id of ['profilePin', 'adminPin', 'allowList']) clearInvalid(id);
  if (r.ok) {
    say('');
    $('profilePin').value = ''; $('adminPin').value = '';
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
  if (r.ok) { $('profilePin').value = ''; $('adminPin').value = ''; draft = null; await render(r.status); setState('ok'); } else say(errText(r.error));
};

// Keyboard focus scrolls controls clear of the sticky action bar, whatever its height.
new ResizeObserver(([e]) => { document.documentElement.style.scrollPaddingBottom = `${Math.ceil(e.borderBoxSize[0].blockSize) + 16}px`; }).observe($('save').parentElement);

render();
