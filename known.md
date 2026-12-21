# Known traps

## Playbooks
- playbooks/brave-lockdown.md — install/remove/reset on a practice PC (policies + per-profile setup)
- playbooks/release.md — build, test and upload a new version to the Chrome Web Store
- playbooks/release-computer-use.md — an agent with computer use (Codex) fills the Web Store dashboard for a prepared release

## TOC
- Browser automation
- Packaging
- Policies

## Browser automation
**cdp, emulation, screenshot** — CDP emulation (color scheme, viewport) is per session and resets on detach: set it and capture in one session (`tests/cdp.mjs` screenshot()).
**brave, headless, screenshot** — `brave --headless=new --screenshot` hangs and never exits on Windows; render via CDP instead (`scripts/render-icons.mjs`).
**brave, load-extension** — Brave 1.101 (Chromium 159) still honours `--load-extension` (Chrome-branded builds dropped it in 137); tests depend on it.
**brave, profile, session** — Brave keeps a profile loaded while other profiles run: `storage.session` survives "close window, reopen profile". Lock on `windows.onRemoved` when no window is left.
**webstore, automation** — Chrome refuses extension scripting on chrome.google.com/webstore (incl. the developer dashboard): Claude in Chrome cannot read or click there.
**brave, lang, ui-language** — `--lang=de` sets `chrome.i18n.getUILanguage()` for tests.
**chrome.idle, idle, 4h** — Chromium caps `chrome.idle` detection at 4 h (`idle_api.cc` kMaxThreshold); longer idle times wait the rest with an alarm (`extension/lib/idle.js`).
**webstore, manifest, description** — Store limits per locale: name ≤ 75, `extDesc` ≤ 132 characters; `npm run pack` refuses longer ones.
**store-shots, lock, file** — A locked profile covers `file://` pages too: render composites (tiles.html) before locking (`scripts/store-shots.mjs`).

## Packaging
**tar, git-bash, windows** — Git Bash's GNU tar reads `D:` as a remote host; use `%SystemRoot%\System32\tar.exe -a` (bsdtar) for zips.

## Policies
**forcelist, unmanaged, crx** — Off-store (self-hosted/unpacked) force-installs are filtered on non-domain-joined Windows; only Chrome Web Store IDs work (unlisted is fine).
**incognito, extension** — Extensions do not run in private windows unless allowed per profile, even when force-installed: disable private + Tor windows by policy.
**chrome.storage, key order** — storage returns object keys re-ordered (sorted); never compare stored objects via JSON.stringify against in-memory ones. Compare fields (PIN record: salt+hash).
