import { localize, send, t, fmtTime } from '../lib/i18n.js';

localize();
const $ = (id) => document.getElementById(id);
const pill = (el, text, cls) => { el.textContent = text; el.className = 'pill ' + cls; };

async function render() {
  const s = await send({ type: 'status' });
  $('label').textContent = s.label || '';
  const locked = s.lock.locked;
  const lockOn = s.lock.enabled && s.lock.hasPin;
  pill($('lockPill'), locked ? t('popStatusLocked') : lockOn ? t('popStatusUnlocked') : t('popStatusOff'), locked ? 'is-accent' : lockOn ? 'is-on' : 'is-off');
  $('lockNow').hidden = !lockOn || locked;
  $('lockedHint').hidden = !locked;

  const d = s.downloads;
  $('dlCard').hidden = !d.block || locked;
  if (d.block) pill($('dlPill'), d.openUntil ? t('popDlOpenUntil', [fmtTime(d.openUntil)]) : t('popDlBlocked'), d.openUntil ? 'is-on' : 'is-off');
  $('dlForm').hidden = !d.windowAllowed || !!d.openUntil;
  $('dlClose').hidden = !d.openUntil;
  $('dlOpen').textContent = t('popOpenWindow', [String(d.windowMin)]);
  $('notConfigured').hidden = lockOn || d.block;
  if (s.lockoutSecs) $('msg').textContent = t('waitSecs', [String(s.lockoutSecs)]);
}

$('lockNow').onclick = async () => { await send({ type: 'lock' }); window.close(); };
$('dlClose').onclick = async () => { await send({ type: 'closeDownloads' }); render(); };
$('dlForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const r = await send({ type: 'openDownloads', pin: $('dlPin').value });
  $('dlPin').value = '';
  $('msg').textContent = r.ok ? '' : r.wait ? t('waitSecs', [String(r.wait)]) : r.error ? t('err' + r.error[0].toUpperCase() + r.error.slice(1)) : t('wrongPin');
  render();
});
$('settings').onclick = () => { chrome.runtime.openOptionsPage(); window.close(); };
render();
