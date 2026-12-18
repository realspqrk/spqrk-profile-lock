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
  port.onDisconnect.addListener(() => { setTimeout(() => { connect(); render(); }, 200); });
}
connect();
setInterval(() => port?.postMessage('ping'), 20000);

const errText = (e) => t('err' + e[0].toUpperCase() + e.slice(1));
function say(text) { $('msg').textContent = text; }
function setState(kind) {
  $('state').className = 'state' + (kind === 'dirty' ? ' is-dirty' : kind === 'ok' ? ' is-ok' : '');
  $('state').textContent = kind === 'dirty' ? t('dirty') : kind === 'ok' ? t('saved') : t('clean');
}
const staged = { removeProfilePin: false, removeAdminPin: false };

let state;
let expiry = 0;
async function render(s) {
  state = s ?? (await send({ type: 'status' }));
  const gated = !state.settings.open;
  $('gate').hidden = !gated;
  $('settings').hidden = gated;
  clearTimeout(expiry);
  if (gated) {
    for (const id of ['profilePin', 'adminPin']) $(id).value = '';
    unstage();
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
    expiry = setTimeout(() => { $('gateMsg').textContent = t('errSettingsLocked'); render(); }, state.settings.until - Date.now() + 500);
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
  unstage();
  syncEnabled();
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
$('settings').addEventListener('input', () => { setState('dirty'); say(''); });

// Removing a PIN is staged until Save, like every other change on this page.
function stage(key, on) {
  staged[key] = on;
  $(key).textContent = on ? t('undoRemove') : t(key);
  $(key + 'Note').hidden = !on;
  $(key === 'removeProfilePin' ? 'profilePin' : 'adminPin').disabled = on;
}
function unstage() { stage('removeProfilePin', false); stage('removeAdminPin', false); setState('clean'); }
for (const key of Object.keys(staged)) $(key).onclick = () => { stage(key, !staged[key]); setState('dirty'); };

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
  const r = await send({ type: 'saveSettings', patch }).finally(() => { $('save').disabled = false; });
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
  if (field) { $(field).setAttribute('aria-invalid', 'true'); $(field).focus(); }
};
for (const id of ['profilePin', 'adminPin']) $(id).addEventListener('input', () => $(id).removeAttribute('aria-invalid'));

$('closeSettings').onclick = async () => { await send({ type: 'closeSettings' }); say(''); $('gateMsg').textContent = ''; render(); };

const gate = pinForm({
  form: $('gateForm'), input: $('gatePin'), msg: $('gateMsg'),
  submit: (pin) => send({ type: 'openSettings', pin }),
  onOk: () => render(),
});

// Two-step remove instead of a native confirm() dialog.
let armed = false;
$('reset').onclick = async () => {
  if (!armed) { armed = true; $('reset').textContent = t('confirmReset'); setTimeout(() => { armed = false; $('reset').textContent = t('reset'); }, 5000); return; }
  const r = await send({ type: 'reset' });
  armed = false; $('reset').textContent = t('reset');
  if (r.ok) { await render(r.status); setState('ok'); } else say(errText(r.error));
};

render();
