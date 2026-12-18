import { localize, send, t, fmtTime } from '../lib/i18n.js';
import { pinForm } from '../lib/pinfield.js';

localize();
const $ = (id) => document.getElementById(id);
const pill = (el, text, cls) => { el.textContent = text; el.className = 'pill ' + cls; };
const errText = (e) => t('err' + e[0].toUpperCase() + e.slice(1));

let refresh = 0;
let wasOpen = null;
async function render() {
  const s = await send({ type: 'status' });
  $('label').textContent = s.label || '';
  const locked = s.lock.locked;
  const lockOn = s.lock.enabled && s.lock.hasPin;
  pill($('lockPill'), locked ? t('popStatusLocked') : lockOn ? t('popStatusUnlocked') : t('popStatusOff'), 'is-off'); // routine state: neutral
  $('lockNow').hidden = !lockOn || locked;
  $('lockedHint').hidden = !locked;

  const d = s.downloads;
  $('dlCard').hidden = !d.block || locked;
  if (d.block) pill($('dlPill'), d.openUntil ? t('popDlOpenUntil', [fmtTime(d.openUntil)]) : t('popDlBlocked'), 'is-off');
  const closedNow = wasOpen && !d.openUntil;
  const focusWasOnClose = document.activeElement === $('dlClose');
  $('dlForm').hidden = !d.windowAllowed || !!d.openUntil;
  $('dlNoWindow').hidden = d.windowAllowed || !!d.openUntil;
  const hosts = d.allowHosts; // host names only: paths and queries stay in the settings
  $('dlAllow').hidden = !hosts.length || !!d.openUntil;
  $('dlAllow').textContent = hosts.length === 1 ? t('popAllowOne', [hosts[0]]) : t('popAllowMany', [String(hosts.length)]);
  $('dlClose').hidden = !d.openUntil;
  $('dlOpen').textContent = t('popOpenWindow', [String(d.windowMin)]);
  $('dlPin').placeholder = $('dlPinLabel').textContent = s.lock.hasPin ? t('pinProfile') : t('pinAdmin');
  $('notConfigured').hidden = lockOn || d.block;
  const wait = s.lockoutSecs[s.lock.hasPin ? 'profile' : 'admin'];
  if (wait && !$('dlForm').hidden) form.wait(wait);
  // Re-render when the window ends while the popup stays open.
  clearTimeout(refresh);
  if (d.openUntil) refresh = setTimeout(render, d.openUntil - Date.now() + 300);
  if (closedNow) { // ended on its own (or elsewhere) while the popup stayed open
    form.show(t('popDlBlockedAgain'), 'ok');
    if (focusWasOnClose && !$('dlForm').hidden) $('dlPin').focus();
  }
  wasOpen = !!d.openUntil;
  return s;
}

const form = pinForm({
  form: $('dlForm'), input: $('dlPin'), msg: $('msg'),
  submit: (pin) => send({ type: 'openDownloads', pin }),
  errorText: (r) => (r?.error ? errText(r.error) : t('wrongPin')),
  onOk: async () => { await render(); form.show(t('popRetryDownload'), 'ok'); $('dlClose').focus(); },
});
$('lockNow').onclick = async () => { await send({ type: 'lock' }); window.close(); };
$('dlClose').onclick = async () => {
  const r = await send({ type: 'closeDownloads' }).catch(() => null);
  wasOpen = false;
  const s = await render().catch(() => null);
  if (!r?.ok || !s || s.downloads.openUntil) { form.show(t('popDlCloseFailed')); return; }
  form.show(t('popDlBlockedAgain'), 'ok');
  if (!$('dlForm').hidden) $('dlPin').focus();
};
$('settings').onclick = () => { chrome.runtime.openOptionsPage(); window.close(); };
window.addEventListener('focus', render);
render();
