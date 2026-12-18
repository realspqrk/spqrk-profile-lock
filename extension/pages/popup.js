import { localize, send, t, fmtTime } from '../lib/i18n.js';
import { pinForm } from '../lib/pinfield.js';

localize();
const $ = (id) => document.getElementById(id);
const pill = (el, text, cls) => { el.textContent = text; el.className = 'pill ' + cls; };
const errText = (e) => t('err' + e[0].toUpperCase() + e.slice(1));

let refresh = 0;
async function render() {
  const s = await send({ type: 'status' });
  $('label').textContent = s.label || '';
  const locked = s.lock.locked;
  const lockOn = s.lock.enabled && s.lock.hasPin;
  pill($('lockPill'), locked ? t('popStatusLocked') : lockOn ? t('popStatusUnlocked') : t('popStatusOff'), lockOn && !locked ? 'is-on' : 'is-off');
  $('lockNow').hidden = !lockOn || locked;
  $('lockedHint').hidden = !locked;

  const d = s.downloads;
  $('dlCard').hidden = !d.block || locked;
  if (d.block) pill($('dlPill'), d.openUntil ? t('popDlOpenUntil', [fmtTime(d.openUntil)]) : t('popDlBlocked'), d.openUntil ? 'is-on' : 'is-off');
  $('dlForm').hidden = !d.windowAllowed || !!d.openUntil;
  $('dlNoWindow').hidden = d.windowAllowed || !!d.openUntil;
  $('dlClose').hidden = !d.openUntil;
  $('dlOpen').textContent = t('popOpenWindow', [String(d.windowMin)]);
  $('dlPin').placeholder = $('dlPinLabel').textContent = s.lock.hasPin ? t('pinProfile') : t('pinAdmin');
  $('notConfigured').hidden = lockOn || d.block;
  const wait = s.lockoutSecs[s.lock.hasPin ? 'profile' : 'admin'];
  if (wait && !$('dlForm').hidden) form.wait(wait);
  // Re-render when the window ends while the popup stays open.
  clearTimeout(refresh);
  if (d.openUntil) refresh = setTimeout(render, d.openUntil - Date.now() + 300);
  return s;
}

const form = pinForm({
  form: $('dlForm'), input: $('dlPin'), msg: $('msg'),
  submit: (pin) => send({ type: 'openDownloads', pin }),
  errorText: (r) => (r?.error ? errText(r.error) : t('wrongPin')),
  onOk: async () => { await render(); form.show(t('popRetryDownload'), 'ok'); $('dlClose').focus(); },
});
$('lockNow').onclick = async () => { await send({ type: 'lock' }); window.close(); };
$('dlClose').onclick = async () => { await send({ type: 'closeDownloads' }); form.show(''); await render(); $('dlPin').focus(); };
$('settings').onclick = () => { chrome.runtime.openOptionsPage(); window.close(); };
window.addEventListener('focus', render);
render();
