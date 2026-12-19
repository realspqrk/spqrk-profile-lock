Publisher: SPQRK

Title: Profile Lock – PIN for shared browser profiles

Summary: Locks a Brave or Chrome profile with a PIN and blocks downloads on shared PCs. Locks on start, when idle and when Windows locks.

Description:
Profile Lock puts a PIN on a Brave or Chrome profile on a shared Windows login, for practices, offices and families (one profile per person).

Features
- Profile PIN: every tab shows the lock screen until the PIN is entered (web pages, internal pages, local files, other extension pages).
- Locks after every start, when the profile has not been used for 1–60 min, when Windows locks, and when its last window closes.
- Cancels downloads in the profile. Viewing and printing PDFs still works.
- Temporary download window (5–60 min) with the PIN; ends on its own, on lock and on restart.
- Exceptions: downloads from chosen sites (e.g. a lab portal) stay allowed while the profile is unlocked.
- Admin PIN (optional) protects settings, so the profile PIN alone cannot loosen the download block.
- After 5 wrong PINs, waiting starts at 30 seconds and doubles, up to 15 minutes.
- German and English, light and dark. PIN: 4–12 digits. Optional name on the lock screen.
- Brave and Chrome (Chromium 120+).

Setup
1. Install the extension and set a profile PIN for each browser profile.
2. Turn the download block on and, if needed, set an admin PIN.
3. To prevent removal, have an admin install the extension by policy.

Limits
For full protection an admin installs it via policy; otherwise it can be removed. With the policy, removal needs an admin who edits the registry.
A deterrent for normal users, not encryption. The profile folder stays readable by the shared Windows account.
Bookmarks and address-bar suggestions stay visible while locked. Brave's new tab page can flash briefly at startup.
Toolbar popups of other extensions (such as a password manager) are not covered. Give them their own PIN.

Privacy
Nothing leaves the device: no servers, no analytics, no third-party code. Tab addresses and download sources are read only on this device, to show the lock screen and apply the download rules. PINs are stored only as a hash (PBKDF2-SHA256) in this browser profile. Privacy policy: https://www.spqrk.at/profile-lock/privacy

Category suggestion: Privacy & Security

Keywords:
- shared PC browser PIN
- block downloads Chrome
- Brave profile lock
- practice office family
- admin PIN download window
