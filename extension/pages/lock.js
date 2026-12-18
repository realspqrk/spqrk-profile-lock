import { localize, send, t } from '../lib/i18n.js';
import { pinForm } from '../lib/pinfield.js';

if (window.top !== window) { document.documentElement.replaceChildren(); throw new Error('framed'); } // never inside a frame
// A network redirect passes the blocked address in the fragment: hand it to the worker and
// take it out of the address bar and history at once.
const passed = location.hash.slice(1);
if (location.hash) history.replaceState(null, '', location.pathname);
localize();
const $ = (id) => document.getElementById(id);

const s = await send({ type: 'status' });
if (!s.lock.locked) { // stale lock page (already unlocked): go on to where the tab wanted to go
  location.replace(/^https?:\/\//.test(passed) ? passed : 'chrome://newtab/');
} else if (passed) {
  await send({ type: 'stash', url: passed });
}
if (s.label) $('title').textContent = t('lockTitleNamed', [s.label]);
document.title = $('title').textContent;

const f = pinForm({ form: $('form'), input: $('pin'), msg: $('msg'), submit: (pin) => send({ type: 'unlock', pin }) });
if (s.lockoutSecs.profile) f.wait(s.lockoutSecs.profile);
