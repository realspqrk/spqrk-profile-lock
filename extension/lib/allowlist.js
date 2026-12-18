// Download allow list: one entry per line.
//   lab.example.com          that host and its subdomains, any port and path
//   *.example.com            same as example.com
//   https://portal.x.at/dl/  URLs that start with this (scheme, host, port, path, query prefix)
// A download is allowed when its URL, its final URL after redirects, or the page that
// started it matches an entry (portals often hand files out from a CDN host).
//
// Stored and compared form: the browser's URL serialization, then lower-cased, on both
// sides. So "über", "%C3%BC" and "%c3%bc" all compare equal, and a stored entry parses
// back to itself.

export const MAX_ENTRIES = 100;
const HOST_RE = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/;
const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

/** Normalizes one line. Returns the stored form, '' for a blank line, or null if invalid. */
export function normalizeEntry(line) {
  // The URL parser drops tabs silently: refuse control characters instead, as the setup script does.
  if (/[\u0000-\u001f\u007f-\u009f]/.test(String(line))) return null;
  const s = String(line).trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) {
    // A fragment never reaches the server, so "#/route/" cannot narrow anything: refuse it
    // rather than silently widen the rule to the whole origin.
    if (s.includes('#')) return null;
    let u;
    try { u = new URL(s); } catch { return null; }
    if (u.username || u.password) return null;
    // Keep a trailing "?" (URL drops an empty query): "/export?" must not match "/export-old".
    const query = u.search || (s.endsWith('?') ? '?' : '');
    return (u.origin + u.pathname + query).toLowerCase();
  }
  // The browser lower-cases and converts names itself (IDN rules, e.g. Greek final sigma):
  // hand it the spelling as typed, never a JavaScript-lower-cased one.
  const raw = s.replace(/^\*\./, '').replace(/\/+$/, '');
  if (/[:/?#@\\\s%]/.test(raw)) return null; // ports, paths, escapes ("lab%2eat") and the like only in URL entries
  let host;
  try { host = new URL(`http://${raw}/`).hostname; } catch { return null; }
  // An IP address must be typed in its plain form: "127.1", "0x7f.1" or full-width digits
  // would otherwise be stored as a different-looking address.
  if (IPV4_RE.test(host)) return raw === host ? host : null;
  // Names are stored as the browser sees them (IDN → punycode).
  return HOST_RE.test(host) && (host.includes('.') || host === 'localhost') ? host : null;
}

/**
 * Parses the textarea. Returns { entries }, or { badLine, reason } with the 1-based line:
 * reason 'invalid' for an entry that cannot be read, 'full' for the first entry past MAX_ENTRIES.
 */
export function parseList(text) {
  const entries = [];
  const lines = String(text ?? '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const e = normalizeEntry(lines[i]);
    if (e === null) return { badLine: i + 1, reason: 'invalid' };
    if (!e || entries.includes(e)) continue;
    if (entries.length === MAX_ENTRIES) return { badLine: i + 1, reason: 'full' };
    entries.push(e);
  }
  return { entries };
}

function hostOf(u) {
  if (u.protocol === 'blob:') { try { return hostOf(new URL(u.pathname)); } catch { return ''; } } // blob:https://host/uuid
  return /^https?:$/.test(u.protocol) ? u.hostname : '';
}

/** True when any of the given URLs matches an entry. */
export function matches(entries, urls) {
  if (!entries?.length) return false;
  for (const url of urls) {
    if (!url) continue;
    let u;
    try { u = new URL(url); } catch { continue; }
    const host = hostOf(u);
    const href = u.href.toLowerCase();
    for (const e of entries) {
      if (/^https?:\/\//.test(e) ? href.startsWith(e) : host && (host === e || host.endsWith('.' + e))) return true;
    }
  }
  return false;
}

/** Host names only, for places that must not show paths or queries (the toolbar popup). */
export function hostsOf(entries) {
  const out = [];
  for (const e of entries || []) {
    let h = e;
    if (/^https?:\/\//.test(e)) { try { h = new URL(e).hostname; } catch { continue; } }
    if (!out.includes(h)) out.push(h);
  }
  return out;
}
