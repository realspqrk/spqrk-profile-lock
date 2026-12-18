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
const FIELDS = { label: 'value', lockEnabled: 'checked', idleMin: 'value', blockDownloads: 'checked', windowAllowed: 'checked', windowMin: 'value' };
const staged = { removeProfilePin: false, removeAdminPin: false };
let lockBeforeRemove = false;
function readDraft() {
  const d = { staged: { ...staged } };
  for (const [id, prop] of Object.entries(FIELDS)) d[id] = $(id)[prop];
  if (staged.removeProfilePin) d.lockEnabled = lockBeforeRemove;
  return d;
}
function applyDraft(d) {
  for (const [id, prop] of Object.entries(FIELDS)) $(id)[prop] = d[id];
  for (const k of Object.keys(staged)) if (d.staged[k] && !$(k).hidden) stage(k, true);
  syncEnabled();
  setState('dirty');
}
let dirty = false;
let draft = null; // survives an expired or revoked grant; PIN fields never do

// ---------- render ----------
let shownOpen = null;
let expiry = 0;
async function refresh() {
  const s = await send({ type: 'status' }).catch(() => null);
  if (s && s.settings.open !== shownOpen) render(s);
}
async function render(s) {
  const state = s ?? (await send({ type: 'status' }));
  const open = state.settings.open;
  if (shownOpen && !open && dirty) draft = readDraft();
  shownOpen = open;
  $('gate').hidden = open;
  $('settings').hidden = !open;
  clearTimeout(expiry);
  disarmReset();
  if (!open) {
    for (const id of ['profilePin', 'adminPin']) $(id).value = '';
    const admin = state.settings.guard === 'admin';
    $('gateSub').textContent = admin ? t('setGateAdmin') : t('setGateProfile');
    $('gatePin').placeholder = $('gatePinLabel').textContent = admin ? t('pinAdmin') : t('pinProfile');
    const wait = state.lockoutSecs[admin ? 'admin' : 'profile'];
    if (wait) gate.wait(wait);
    $('gatePin').focus();
    return;
  }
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
  $('adminPinDesc').textContent = state.adminPin ? t('cardAdminDescSet') : t('cardAdminDescNone');
  $('adminPin').placeholder = state.adminPin ? '••••' : '';
  $('removeAdminPin').hidden = !state.adminPin;
  $('closeSettings').hidden = !state.settings.guard;
  for (const k of Object.keys(staged)) stage(k, false);
  syncEnabled();
  dirty = false;
  setState('clean');
  if (draft) { applyDraft(draft); dirty = true; draft = null; }
}
function syncEnabled() {
  const block = $('blockDownloads').checked;
  $('windowAllowed').disabled = !block;
  $('windowCard').classList.toggle('is-disabled', !block);
  const win = block && $('windowAllowed').checked;
  $('windowMin').disabled = !win;
  $('windowMinCard').classList.toggle('is-disabled', !win);
}
$('blockDownloads').addEventListener('change', syncEnabled);
$('windowAllowed').addEventListener('change', syncEnabled);
$('settings').addEventListener('input', () => { dirty = true; setState('dirty'); say(''); });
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
for (const key of Object.keys(staged)) $(key).onclick = () => { stage(key, !staged[key]); dirty = true; setState('dirty'); };

$('save').onclick = async () => {
  const patch = {
    label: $('label').value,
    lockEnabled: $('lockEnabled').checked,
    idleMin: Number($('idleMin').value),
    blockDownloads: $('blockDownloads').checked,
    windowAllowed: $('windowAllowed').checked,
    windowMin: Number($('windowMin').value),
  };
  if (staged.removeProfilePin) { patch.removeProfilePin = true; patch.lockEnabled = false; }
  else if ($('profilePin').value) patch.newProfilePin = $('profilePin').value;
  if (staged.removeAdminPin) patch.removeAdminPin = true;
  else if ($('adminPin').value) patch.newAdminPin = $('adminPin').value;
  $('save').disabled = true;
  const r = await send({ type: 'saveSettings', patch }).catch(() => ({ ok: false, error: 'disconnected' })).finally(() => { $('save').disabled = false; });
  for (const id of ['profilePin', 'adminPin']) $(id).removeAttribute('aria-invalid');
  if (r.ok) {
    say('');
    $('profilePin').value = ''; $('adminPin').value = '';
    await render(r.status);
    setState('ok');
    return;
  }
  if (r.error === 'settingsLocked') { $('gateMsg').textContent = t('errSettingsLocked'); return render(); }
  say(errText(r.error));
  const field = { pinFormatProfile: 'profilePin', pinFormatAdmin: 'adminPin', needProfilePin: 'profilePin' }[r.error];
  if (field) { $(field).setAttribute('aria-invalid', 'true'); $(field).setAttribute('aria-describedby', 'msg'); $(field).focus(); }
};
for (const id of ['profilePin', 'adminPin']) $(id).addEventListener('input', () => $(id).removeAttribute('aria-invalid'));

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

render();
