# Profile Lock (SPQRK)

MV3 extension for Brave/Chromium on **shared Windows logins**: a PIN per browser profile,
a download guard with a PIN-opened time window, and a policy playbook that makes it
non-removable. Built for a veterinary practice where several doctors share one Windows
account. A deterrent against normal users, not encryption: see "Limits".

## What it does

| Feature | Behaviour |
|---|---|
| Profile lock | Every tab (web pages, `brave://` pages, `file://`, other extension pages) shows the lock page until the profile PIN is entered. Locked by default after every browser start, after 1–60 min without use of this profile (machine idle, or the profile not in focus while other work goes on), on Windows screen lock and when the profile's last window closes. Open pages get an opaque cover first; the lock URL never shows the original address. |
| Download guard | Cancels every download in the profile (filename stage, plus a check on every new download item). With the profile PIN, downloads open for 5–60 min; the window closes on its own, on lock and on restart. An allow list (hosts with subdomains, or URL prefixes) lets downloads from fixed sites through, e.g. a lab portal; it matches the file URL, the final URL after redirects or the page that started the download. A locked profile never downloads. The window decides when a download may *start*; a download already running finishes. Errors fail closed. |
| Settings guard | Admin PIN (if set) or profile PIN protects the settings, so an owner who knows only the profile PIN cannot loosen the download guard. Access belongs to the one settings tab that entered the PIN and ends when it closes or reloads, on lock, or after 10 min. |
| Setup | One setup file for a whole PC (`scripts/profile-lock-setup.ps1`): settings, PINs (stored as PBKDF2 hashes), download exceptions per profile, delivered through the extension's admin policy; each profile takes its setup when the script opens it. The settings page also exports a profile to a file and imports one. |
| Brute force | 5 misses, then 30 s doubling up to 15 min, counted separately for the profile PIN and the admin PIN. |
| UI | German and English (browser language), light and dark, PV5 design tokens (brand orange `#ca3f00`). |

## Layout

- `extension/` — the extension (no build step). `sw.js` holds all logic; `pages/` lock, popup, settings.
- `scripts/brave-lockdown.ps1` — machine policies (force-install, no private/guest windows, DevTools off for the extension). See `playbooks/brave-lockdown.md`.
- `scripts/profile-lock-setup.ps1` — sets up every profile of a PC from one setup file (settings, PINs as hashes, download exceptions) through the extension's admin policy; `scripts/setup.example.json`. See `playbooks/profile-lock-setup.md`.
- `scripts/pack.mjs` — store zip into `dist/`. `scripts/render-icons.mjs` — PNGs from `icons/icon.svg`.
- `tests/e2e.mjs` — end-to-end over CDP with a throwaway Brave (`npm test`; run elevated to include the setup script's policy path). `tests/lockdown.tests.ps1`, `tests/setup.tests.ps1` — the scripts against scratch registry keys (`npm run test:policy`, `npm run test:setup`).
- `store/` — listing texts, privacy policy, permission justifications.

## Limits (say them out loud)

- Without the force-install policy, anyone can remove the extension (right-click the icon). With it, removal needs an admin who edits the registry.
- The profile folder is readable by the shared Windows account. Data at rest is not encrypted by this extension.
- Bookmarks bar and address-bar suggestions stay visible while locked; Brave's new tab page can flash for a moment at startup.
- Other extensions' toolbar popups (e.g. a password manager) are not covered: give them their own PIN.
- Native side panels (reading list, bookmarks) are not covered. Leo AI, whose chat history would show there, is switched off by the policy script along with the other Brave extras (Rewards, Wallet, VPN, News, Talk, Playlist, email aliases, Wayback prompts, Web Discovery, usage analytics); `-KeepBraveExtras` leaves them alone.
- Downloads that bypass Chromium's download manager (Save Page As, saving an edited PDF from the viewer) may not be stopped; `DownloadRestrictions` does not cover them either. For a hard block use OS-level controls.
- A page with a "Leave site?" dialog keeps its cover but stays loaded until the dialog is answered.
- Unlock returns each tab to its page within one browser session. After a restart while locked, tabs open as new tab pages: no addresses are written to disk.

## Develop

```
npm test                  # E2E, headless (HEADED=1 to watch)
npm run test:policy       # policy script
npm run pack              # dist/profile-lock-<version>.zip
```
