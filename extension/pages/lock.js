import { localize, send, t } from '../lib/i18n.js';

if (window.top !== window) document.documentElement.replaceChildren(); // never inside a frame
localize();
const $ = (id) => document.getElementById(id);

const s = await send({ type: 'status' });
if (s.label) { $('title').textContent = t('lockTitleNamed', [s.label]); }
document.title = $('title').textContent;
if (!s.lock.locked) { // stale lock page (already unlocked elsewhere): go back
  let target = '';
  try { target = decodeURIComponent(location.hash.slice(1)); } catch {}
  if (/^https?:/.test(target)) location.replace(target);
}
if (s.lockoutSecs) $('msg').textContent = t('waitSecs', [String(s.lockoutSecs)]);

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pin = $('pin').value;
  $('pin').value = '';
  if (!pin) return;
  const r = await send({ type: 'unlock', pin });
  if (!r?.ok) $('msg').textContent = r?.wait ? t('waitSecs', [String(r.wait)]) : t('wrongPin');
});
