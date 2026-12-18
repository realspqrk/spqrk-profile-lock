# Profile Lock (SPQRK)

MV3 extension for Brave/Chromium on **shared Windows logins**: a PIN per browser profile,
a download guard with a PIN-opened time window, and a policy playbook that makes it
non-removable. Built for a veterinary practice where several doctors share one Windows
account. A deterrent against normal users, not encryption: see "Limits".

## What it does

| Feature | Behaviour |
|---|---|
| Profile lock | Every tab (web pages, `brave://` pages, `file://`, other extension pages) shows the lock page until the profile PIN is entered. Locked by default after every browser start, on idle (1–60 min), on Windows screen lock and when the profile's last window closes. |
| Download guard | Cancels every download in the profile. With the PIN, downloads open for 5–60 min; the window closes on its own, on lock and on restart. |
| Settings guard | Admin PIN (if set) or profile PIN protects the settings, so an owner who knows only the profile PIN cannot loosen the download guard. |
| Brute force | 5 misses, then 30 s doubling up to 15 min. |
| UI | German and English (browser language), light and dark, PV5 design tokens (brand orange `#ca3f00`). |

## Layout

- `extension/` — the extension (no build step). `sw.js` holds all logic; `pages/` lock, popup, settings.
- `scripts/brave-lockdown.ps1` — machine policies (force-install, no private/guest windows, DevTools off for the extension). See `playbooks/brave-lockdown.md`.
- `scripts/pack.mjs` — store zip into `dist/`. `scripts/render-icons.mjs` — PNGs from `icons/icon.svg`.
- `tests/e2e.mjs` — end-to-end over CDP with a throwaway Brave (`npm test`). `tests/lockdown.tests.ps1` — policy script against a scratch registry key (`npm run test:policy`).
- `store/` — listing texts, privacy policy, permission justifications.

## Limits (say them out loud)

- Without the force-install policy, anyone can remove the extension (right-click the icon). With it, removal needs an admin who edits the registry.
- The profile folder is readable by the shared Windows account. Data at rest is not encrypted by this extension.
- Bookmarks bar and address-bar suggestions stay visible while locked; Brave's new tab page can flash for a moment at startup.
- Other extensions' toolbar popups (e.g. a password manager) are not covered: give them their own PIN.

## Develop

```
npm test                  # E2E, headless (HEADED=1 to watch)
npm run test:policy       # policy script
npm run pack              # dist/profile-lock-<version>.zip
```
