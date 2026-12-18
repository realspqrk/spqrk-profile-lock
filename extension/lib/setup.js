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

export const IDLE_CHOICES = [1, 2, 5, 10, 15, 30, 60];
export const WINDOW_CHOICES = [5, 10, 15, 30, 60];
export const FILE_FORMAT = 'spqrk-profile-lock-setup';
const SETUP_DEFAULTS = { label: '', lockEnabled: false, idleMin: 5, blockDownloads: false, windowAllowed: false, windowMin: 10, allowList: [] };
const KEYS = new Set([...Object.keys(SETUP_DEFAULTS), 'profilePin', 'adminPin']);

const isRecord = (r) => !!r && typeof r === 'object' && /^[0-9a-f]{32}$/.test(r.salt) && /^[0-9a-f]{64}$/.test(r.hash)
  && Number.isInteger(r.iter) && r.iter >= 100000 && r.iter <= 2000000;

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

/**
 * Reads a setup file: either one profile { format, profile } or a whole office
 * { format, defaults?, profiles: [ { name, ... } ] } as profile-lock-setup.ps1 takes it.
 * Returns { ok: true, setups: [{ name, spec }] } or { ok: false }.
 */
export function readSetupFile(text) {
  let j;
  try { j = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch { return { ok: false }; }
  if (!j || j.format !== FILE_FORMAT) return { ok: false };
  if (j.profile && typeof j.profile === 'object') return { ok: true, setups: [{ name: '', spec: j.profile }] };
  if (!Array.isArray(j.profiles) || !j.profiles.length) return { ok: false };
  const setups = [];
  for (const p of j.profiles) {
    if (!p || typeof p.name !== 'string' || !p.name.trim()) return { ok: false };
    const { name, braveProfile, ...rest } = p; // braveProfile only tells the script where to open it
    setups.push({ name: name.trim(), spec: { ...(j.defaults || {}), ...rest } });
  }
  return { ok: true, setups };
}
