import { localize, send, t } from '../lib/i18n.js';

localize();
const $ = (id) => document.getElementById(id);
const IDLE = [1, 2, 5, 10, 15, 30, 60];
const WINDOW = [5, 10, 15, 30, 60];
const fill = (sel, values) => sel.replaceChildren(...values.map((v) => new Option(t('minutes', [String(v)]), String(v))));
fill($('idleMin'), IDLE);
fill($('windowMin'), WINDOW);
$('version').textContent = 'v' + chrome.runtime.getManifest().version;

const errText = (e) => t('err' + e[0].toUpperCase() + e.slice(1));
function say(text, ok = false) { $('msg').textContent = text; $('msg').classList.toggle('is-ok', ok); }

let state;
async function render(s) {
  state = s ?? (await send({ type: 'status' }));
  const gated = !state.settings.open;
  $('gate').hidden = !gated;
  $('settings').hidden = gated;
  if (gated) {
    $('gateSub').textContent = state.settings.guard === 'admin' ? t('setGateAdmin') : t('setGateProfile');
    if (state.lockoutSecs) $('gateMsg').textContent = t('waitSecs', [String(state.lockoutSecs)]);
    $('gatePin').focus();
    return;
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

async function save(patch) {
  const r = await send({ type: 'saveSettings', patch });
  if (r.ok) { say(t('saved'), true); $('profilePin').value = ''; $('adminPin').value = ''; await render(r.status); return true; }
  say(errText(r.error));
  if (r.error === 'settingsLocked') await render();
  return false;
}

$('gateForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const r = await send({ type: 'openSettings', pin: $('gatePin').value });
  $('gatePin').value = '';
  if (r.ok) { $('gateMsg').textContent = ''; return render(); }
  $('gateMsg').textContent = r.wait ? t('waitSecs', [String(r.wait)]) : t('wrongPin');
});

$('save').onclick = () => {
  const patch = {
    label: $('label').value,
    lockEnabled: $('lockEnabled').checked,
    idleMin: Number($('idleMin').value),
    blockDownloads: $('blockDownloads').checked,
    windowAllowed: $('windowAllowed').checked,
    windowMin: Number($('windowMin').value),
  };
  if ($('profilePin').value) patch.newProfilePin = $('profilePin').value;
  if ($('adminPin').value) patch.newAdminPin = $('adminPin').value;
  return save(patch);
};
$('removeProfilePin').onclick = () => save({ removeProfilePin: true });
$('removeAdminPin').onclick = () => save({ removeAdminPin: true });
$('closeSettings').onclick = async () => { await send({ type: 'closeSettings' }); say(''); render(); };

// Two-step remove instead of a native confirm() dialog.
let armed = false;
$('reset').onclick = async () => {
  if (!armed) { armed = true; $('reset').textContent = t('confirmReset'); setTimeout(() => { armed = false; $('reset').textContent = t('reset'); }, 5000); return; }
  const r = await send({ type: 'reset' });
  armed = false; $('reset').textContent = t('reset');
  if (r.ok) { say(t('saved'), true); render(r.status); } else say(errText(r.error));
};

render();
