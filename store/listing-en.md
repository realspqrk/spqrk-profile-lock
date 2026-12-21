Publisher: SPQRK

Title (from the package, extName): Profile Lock – PIN for browser profiles

Summary (from the package, extDesc, max. 132 characters): Protects a browser profile with a PIN and blocks downloads on shared computers. Locks on restart, when idle and on screen lock.

Description:
One computer, one login, several people: the till in a shop, the front desk of a shared doctor's office. Each person has a Chrome or Brave profile, but any profile is one click away for everyone. Someone opens the wrong one by accident, or on purpose: an employee looks around in the owner's profile.

Profile Lock puts a PIN in front of the profiles you choose and can block downloads in them. A deterrent for normal users, not encryption.

Features
- Profile PIN: every tab shows the lock screen until the PIN is entered (web pages, internal pages, local files, other extension pages).
- Locks after every browser start, when the screen locks, when the profile's last window closes, and after an idle time you choose: 1, 2, 5, 10, 15 or 30 min, 1, 2, 4 or 8 h, or never. "Never" only turns off the idle timer; the other triggers stay.
- Lock at once from the toolbar or with Alt+Shift+L.
- Cancels downloads in the profile. Viewing and printing PDFs still works.
- Temporary download window (5–60 min) with the PIN; ends on its own, on lock and on restart.
- Exceptions: downloads from chosen sites (e.g. a lab portal) stay allowed while the profile is unlocked.
- Admin PIN (optional) protects settings, so the profile PIN alone cannot loosen the download block.
- After 5 wrong PINs, waiting starts at 30 seconds and doubles, up to 15 minutes.
- Setup file: set up every profile of a computer from one file, imported on each profile's settings page.
- German and English, light and dark. PIN: 4–12 digits. Optional name on the lock screen.
- Chrome and Brave (Chromium 120+) on Windows, macOS and Linux.

Setup
1. Install the extension in each browser profile that needs it (it does not carry over to other profiles; the icon may sit in the puzzle-piece menu until you pin it). Open Settings, set a profile PIN and turn the lock on.
2. Turn the download block on. It needs a PIN: the profile PIN, or an admin PIN when the profile PIN alone must not open the settings.
3. To prevent removal, have an admin install the extension by policy (ExtensionInstallForcelist). Guide and a Windows deployment kit: https://github.com/realspqrk/spqrk-profile-lock

Limits
To stop people removing it, an admin installs it by policy; otherwise it can be removed. With the policy, removal needs an admin who changes the policy.
A deterrent for normal users, not encryption. The profile folder stays readable by the shared computer account.
The screen-lock trigger works where the system reports a locked screen (Windows, macOS, ChromeOS; on Linux it depends on the desktop).
Bookmarks and address-bar suggestions stay visible while locked. Brave's new tab page can flash briefly at startup.
Toolbar popups of other extensions (such as a password manager) are not covered. Give them their own PIN.

Free and open source (MIT): https://github.com/realspqrk/spqrk-profile-lock

Privacy
Nothing leaves the device: no servers, no analytics, no third-party code. Tab addresses and download sources are read only on this device, to show the lock screen and apply the download rules. PINs are stored only as a hash (PBKDF2-SHA256) in this browser profile. Privacy policy: https://www.spqrk.at/profile-lock/privacy

Category suggestion: Privacy & Security

Keywords:
- shared computer browser PIN
- lock browser profile
- block downloads Chrome
- Brave profile lock
- point of sale, practice, office
