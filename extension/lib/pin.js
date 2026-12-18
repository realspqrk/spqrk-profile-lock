// PIN hashing: PBKDF2-SHA256 with a per-PIN random salt. Offline brute force of a
// 4-12 digit PIN is cheap for anyone who can read the profile folder; this hash only
// keeps the PIN out of plain sight. The real guard is the online backoff in sw.js.
export const PIN_RE = /^\d{4,12}$/;
const ITER = 210000;
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (h) => new Uint8Array(h.match(/../g).map((x) => parseInt(x, 16)));

async function derive(pin, saltHex, iter) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(saltHex), iterations: iter }, key, 256));
}
export async function makePin(pin) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return { salt, iter: ITER, hash: await derive(String(pin), salt, ITER) };
}
export async function checkPin(rec, pin) {
  if (!rec) return false;
  const got = await derive(String(pin ?? ''), rec.salt, rec.iter);
  let diff = got.length ^ rec.hash.length;
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ rec.hash.charCodeAt(i);
  return diff === 0;
}
