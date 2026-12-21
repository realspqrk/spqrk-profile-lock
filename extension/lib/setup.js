// Profile setups: one profile's complete settings, as written by scripts/profile-lock-setup.ps1
// into the extension's managed storage (admin policy), or exported to / imported from a file.
//
//   { label, lockEnabled, idleMin, profilePin, adminPin,
//     blockDownloads, windowAllowed, windowMin, allowList: [..] }
//
// A PIN is either a record { salt, iter, hash } (PBKDF2-SHA256, see pin.js) or, in a file a
// person wrote, the plain PIN as a string. Missing fields take the defaults: applying a setup
// always gives the same result, whatever the profile had before.

import { PIN_RE } from './pin.js';
import { parseList } from './allowlist.js';
import { IDLE_CHOICES } from './idle.js';

export { IDLE_CHOICES };
export const WINDOW_CHOICES = [5, 10, 15, 30, 60];
export const FILE_FORMAT = 'spqrk-profile-lock-setup';
const SETUP_DEFAULTS = { label: '', lockEnabled: false, idleMin: 5, blockDownloads: false, windowAllowed: false, windowMin: 10, allowList: [] };
const KEYS = new Set([...Object.keys(SETUP_DEFAULTS), 'profilePin', 'adminPin']);

export const ITER_MIN = 100000;
export const ITER_MAX = 2000000;
// Strict types: a one-element array would pass a regex test by coercion and break checkPin.
const isRecord = (r) => !!r && typeof r === 'object' && !Array.isArray(r)
  && typeof r.salt === 'string' && /^[0-9a-f]{32}$/.test(r.salt)
  && typeof r.hash === 'string' && /^[0-9a-f]{64}$/.test(r.hash)
  && Number.isInteger(r.iter) && r.iter >= ITER_MIN && r.iter <= ITER_MAX;

/**
 * Checks a setup. Returns { ok: true, setup } with every field filled in and PINs as
 * { record } or { plain } (or null), or { ok: false, field } naming the first bad field.
 */
export function checkSetup(spec) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return { ok: false, field: '' };
  for (const k of Object.keys(spec)) if (!KEYS.has(k)) return { ok: false, field: k };
  const s = { ...SETUP_DEFAULTS, ...spec };
  if (typeof s.label !== 'string' || s.label.trim().length > 40) return { ok: false, field: 'label' };
  for (const k of ['lockEnabled', 'blockDownloads', 'windowAllowed']) if (typeof s[k] !== 'boolean') return { ok: false, field: k };
  if (!IDLE_CHOICES.includes(s.idleMin)) return { ok: false, field: 'idleMin' };
  if (!WINDOW_CHOICES.includes(s.windowMin)) return { ok: false, field: 'windowMin' };
  if (!Array.isArray(s.allowList) || s.allowList.some((e) => typeof e !== 'string')) return { ok: false, field: 'allowList' };
  // One entry per list item: a line break inside one would turn it into two entries.
  const broken = s.allowList.findIndex((e) => /[\r\n]/.test(e));
  if (broken >= 0) return { ok: false, field: 'allowList', line: broken + 1 };
  const list = parseList(s.allowList.join('\n'));
  if (list.badLine) return { ok: false, field: 'allowList', line: list.badLine };
  const pin = (v) => (v == null ? null : typeof v === 'string' ? (PIN_RE.test(v) ? { plain: v } : undefined) : isRecord(v) ? { record: { salt: v.salt, iter: v.iter, hash: v.hash } } : undefined);
  const profilePin = pin(s.profilePin), adminPin = pin(s.adminPin);
  if (profilePin === undefined) return { ok: false, field: 'profilePin' };
  if (adminPin === undefined) return { ok: false, field: 'adminPin' };
  if (s.lockEnabled && !profilePin) return { ok: false, field: 'profilePin' };
  if (s.blockDownloads && !profilePin && !adminPin) return { ok: false, field: 'adminPin' };
  return { ok: true, setup: { ...s, label: s.label.trim(), allowList: list.entries, profilePin, adminPin, windowAllowed: s.blockDownloads && s.windowAllowed } };
}

/** The profile's settings as a setup, with PIN records (never plain PINs: there are none). */
export function exportSetup(cfg) {
  return {
    label: cfg.label, lockEnabled: cfg.lock.enabled, idleMin: cfg.lock.idleMin,
    profilePin: cfg.lock.pin, adminPin: cfg.adminPin,
    blockDownloads: cfg.downloads.block, windowAllowed: cfg.downloads.windowAllowed, windowMin: cfg.downloads.windowMin,
    allowList: cfg.downloads.allow,
  };
}

// Top-level fields of the two file shapes, exactly as written (a misspelt "defauts" must not
// silently drop the defaults with their PINs). The office shape matches profile-lock-setup.ps1.
const EXPORT_KEYS = new Set(['format', 'version', 'exported', 'profile']);
const OFFICE_KEYS = new Set(['format', 'extensionId', 'browser', 'defaults', 'profiles', 'unmanagedProfiles', 'comment']);
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Reads a setup file: either one profile { format, profile } (an export) or a whole office
 * { format, defaults?, profiles: [ { name, ... } ] } as profile-lock-setup.ps1 takes it.
 * Every entry is checked here, so a bad file is refused before anything can be applied.
 * Returns { ok: true, setups: [{ name, spec }] } or { ok: false, reason, name?, field?, line? }
 * with reason json | format | top | empty | name | duplicate | invalid.
 */
export function readSetupFile(text) {
  let j;
  try { j = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch { return { ok: false, reason: 'json' }; }
  if (!isObject(j) || j.format !== FILE_FORMAT) return { ok: false, reason: 'format' };
  const single = Object.hasOwn(j, 'profile');
  const allowed = single ? EXPORT_KEYS : OFFICE_KEYS;
  const stray = Object.keys(j).find((k) => !allowed.has(k));
  if (stray !== undefined) return { ok: false, reason: 'top', field: stray };
  let setups;
  if (single) {
    if (!isObject(j.profile)) return { ok: false, reason: 'invalid', name: '', field: 'profile' };
    setups = [{ name: '', spec: j.profile }];
  } else {
    if (!Array.isArray(j.profiles) || !j.profiles.length) return { ok: false, reason: 'empty' };
    if (Object.hasOwn(j, 'defaults') && !isObject(j.defaults)) return { ok: false, reason: 'invalid', name: '', field: 'defaults' };
    const defaults = j.defaults || {};
    setups = [];
    const seen = new Set();
    for (const p of j.profiles) {
      if (!isObject(p) || typeof p.name !== 'string' || !p.name.trim()) return { ok: false, reason: 'name' };
      const name = p.name.trim();
      if (seen.has(name.toLowerCase())) return { ok: false, reason: 'duplicate', name };
      seen.add(name.toLowerCase());
      const { name: _n, braveProfile: _b, ...rest } = p; // braveProfile only tells the script where to open it
      setups.push({ name, spec: { ...defaults, ...rest } });
    }
  }
  for (const s of setups) {
    const c = checkSetup(s.spec);
    if (!c.ok) return { ok: false, reason: 'invalid', name: s.name, field: c.field, line: c.line };
  }
  return { ok: true, setups };
}
