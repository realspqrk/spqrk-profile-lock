<div align="center">

<img src="extension/icons/icon.svg" width="104" alt="Profile Lock logo: a white padlock on an orange rounded square">

# Profile Lock

### A PIN for each browser profile on a shared computer.

A Manifest V3 extension for Chrome and Brave on Windows, macOS and Linux. It locks the profiles you choose and can block downloads. An optional Windows deployment kit force-installs it, so normal users cannot remove it.

[![Chrome Web Store][cws-badge]][cws]
[![Chrome Web Store users][cws-users-badge]][cws]
[![Release][release-badge]][release]
[![License: MIT][mit-badge]](LICENSE)
[![Manifest V3][mv3-badge]][mv3]
[![Chrome · Brave][browser-badge]](#install)
[![Windows · macOS · Linux][os-badge]](#install)
[![Deutsch · English][i18n-badge]](extension/_locales)
[![Sponsor][sponsor-badge]](#support)

**[Install from the Chrome Web Store][cws]** · [What it does](#what-it-does) · [Force-install by policy](#force-install-by-policy) · [Windows deployment kit](#windows-deployment-kit-optional-hardening) · [Limits](#limits)

</div>

> [!WARNING]
> **A deterrent, not encryption.** Profile Lock keeps normal users out of each other's profiles. It does not encrypt the profile's data, and someone with admin rights can remove it (see [Limits](#limits)).<br>
> **Free and open source (MIT). No support, no warranty, no liability.** Not affiliated with Google or Brave.

One computer, one login, several people: the till at a shop, the front desk of a shared doctor's office. Most of the work lives in the browser, and a separate OS account for each person would mean logging out and in all day. So each person gets a Chrome or Brave profile instead. But any profile is one click away for everyone at that computer: mail, banking, the practice software. Someone opens the wrong one by accident, or on purpose: an employee looks around in the owner's profile.

**Profile Lock** puts a PIN in front of the profiles you choose. A locked profile shows a lock page in every tab and does not save downloads. It locks after every browser start, when the screen locks, when the profile's last window closes and after an idle time you choose. While unlocked, it can also cancel downloads, except from allow-listed sites or during a short window that a PIN opens.

It started at a veterinary practice where the doctors share one Windows login.

<p align="center"><img src="store/assets/en/screenshot-1-1280x800.png" width="720" alt="Lock page in a browser tab: Profile “Katharina” is locked. Enter the profile PIN to continue. A PIN field, an Unlock button and a hint for someone who opened the wrong profile."></p>

## What's new in 1.1

- **Idle lock up to 8 hours, or never.** Choices: 1, 2, 5, 10, 15 or 30 min, 1, 2, 4 or 8 h, or Never. Never only turns off the idle timer: the profile still locks when the screen locks, when its last window closes, after a browser restart, and with the toolbar button or Alt+Shift+L.
- **Setup files** accept `idleMin` 120, 240, 480 and 0 (never).
- **Platform-neutral wording** in the extension: "screen lock" and "browser profile".
- **Open source:** the settings page links to this repository.

## What it does

| Feature | Behaviour |
|---|---|
| Profile lock | Off until set up. When on, every tab (web pages, internal pages such as `chrome://` or `brave://`, `file://`, other extension pages) shows the lock page until the profile PIN is entered. Locks after every browser start, when the screen locks, when the profile's last window closes, and after the chosen time without input on the computer or with this profile out of focus: 1, 2, 5, 10, 15 or 30 min, 1, 2, 4 or 8 h, or never. Open pages get an opaque cover first; the lock URL never shows the original address. Lock at once with the toolbar button or Alt+Shift+L. |
| Download guard | Off until set up. When on, cancels each download as it starts (one already running finishes). Allow-listed sites always work while unlocked: a host covers its subdomains, a URL prefix matches the start of an address; both are checked against the file, its final address and the page that started the download. A PIN (the profile PIN, or the admin PIN where there is none) opens all downloads for 5, 10, 15, 30 or 60 min; the window closes on its own, on lock and on restart. A locked profile never downloads. Errors fail closed. Viewing and printing PDFs still works. |
| Settings guard | The admin PIN, if set, is the only PIN that opens the settings, so someone who knows only the profile PIN cannot loosen the download guard. Without an admin PIN, the profile PIN opens them; with no PIN at all, they open without one. Access belongs to the one settings tab that entered the PIN and ends when it closes or reloads, on lock, or after 10 min. |
| Setup file | One file describes every profile of a computer: settings, PINs (stored as PBKDF2 hashes) and download exceptions. Import it on each profile's settings page, or let the Windows kit deliver it by policy. The settings page also exports a profile. |
| Brute force | 5 misses, then 30 s doubling up to 15 min, counted separately for the profile PIN and the admin PIN. |
| UI | German and English (browser language), light and dark, SPQRK orange `#ca3f00`. |

## Install

1. **Install** Profile Lock from the [Chrome Web Store][cws] in every profile that needs it. Brave installs from the store too. Needs Chromium 120 or newer, which any current Chrome or Brave is.
2. **Set it up per profile:** install it in each profile that needs it (it does not carry over), then puzzle-piece menu → Profile Lock (pin the icon) → Settings. Set a profile PIN, turn the lock on, choose the idle time. Optional: an admin PIN for the settings, the download block, an allow list, a download window.
3. **Several profiles at once:** write one setup file (start from [`scripts/setup.example.json`](scripts/setup.example.json); fields in the [setup playbook](playbooks/profile-lock-setup.md#setup-file)), then in each profile: Settings → Setup → "Import file …" → choose that profile's setup → "Apply …" → "Replace". Delete the file afterwards: it holds the plain PINs.
4. **On a shared computer, force-install it by policy** (next section). Without the policy, anyone can remove the extension with a right-click on its icon.

## Force-install by policy

Chrome and Brave install an extension that the policy `ExtensionInstallForcelist` names, and users cannot remove or disable it. Profile Lock's store ID is `kegbnhlcelkeemomidchbhmkfbajmanp`; the store is also the route that works on computers not joined to a domain or MDM. Policies apply to every profile of the browser.

| OS | Where the policy goes |
|---|---|
| Windows | Registry, `HKLM\SOFTWARE\Policies\BraveSoftware\Brave` or `HKLM\SOFTWARE\Policies\Google\Chrome`. For Brave, the [Windows deployment kit](#windows-deployment-kit-optional-hardening) writes it for you. |
| macOS | A configuration profile (`.mobileconfig`, usually from an MDM) for the preference domain `com.google.Chrome` or `com.brave.Browser`. `defaults write` sets policies only at the recommended level, and the force-install list is mandatory-only. |
| Linux | A JSON file in `/etc/opt/chrome/policies/managed/` (Chrome) or `/etc/brave/policies/managed/` (Brave). |

The policies that matter, as a Linux policy file (the same names and values apply in the registry and in a configuration profile):

```json
{
  "ExtensionInstallForcelist": ["kegbnhlcelkeemomidchbhmkfbajmanp"],
  "IncognitoModeAvailability": 1,
  "BrowserGuestModeEnabled": false,
  "BrowserAddPersonEnabled": false
}
```

Extensions do not run in private windows, so `IncognitoModeAvailability` 1 turns those off; guest windows and new profiles would start unprotected. In Brave add `"TorDisabled": true` (private windows with Tor). Restart the browser completely and check `chrome://policy` or `brave://policy`. Official docs: [Chrome Enterprise policy list](https://chromeenterprise.google/policies/), [Chrome on Linux](https://www.chromium.org/administrators/linux-quick-start/), [Chrome on Mac](https://support.google.com/chrome/a/answer/9020077), [Brave group policy](https://support.brave.app/hc/en-us/articles/360039248271-Group-Policy).

## Windows deployment kit (optional hardening)

For Brave on Windows, two PowerShell scripts do the policy work and set up a whole computer from one file. [`brave-lockdown.ps1`](scripts/brave-lockdown.ps1) force-installs Profile Lock and blocks private and guest windows, DevTools for the extension, new profiles and the Brave extras (Leo, Wallet, Rewards, VPN, News …). [`profile-lock-setup.ps1`](scripts/profile-lock-setup.ps1) delivers the setup file through the extension's admin policy, so each profile picks up its setup.

```text
you    Set up Profile Lock on this PC with the playbook. Katharina: PIN for
       her profile, downloads only from the lab portal. Praxis and Empfang:
       no profile PIN, downloads blocked. Gerhard's profile stays as it is.
agent  Wrote praxis.json, dry run is clean: 3 setups, 1 unmanaged profile.
       Please confirm the elevation prompt for -Install.
       … 4 min later …
agent  All three profiles took their setups. Acceptance test passed except
       the lab download in Katharina: her allow list has the site, but
       Brave's own DownloadRestrictions=3 still blocks it. Who owns that policy?
```

### Deploy on site with an AI agent

The fast route: copy the repo to the computer, start your local coding agent (Claude Code, Codex, …) in it and let it follow [`playbooks/profile-lock-setup.md`](playbooks/profile-lock-setup.md). The playbook is written for an agent: every step is a command plus what to check. The setup script checks the whole file (PIN format, allow list, profile mapping, extension ID) and writes nothing if a check fails. It cannot tell whether a PIN went to the right person: that check is yours.

#### Before the visit

- Agreed with the people on site: who gets which profile PIN, the admin PIN (only the admin knows it), lock times, which sites must always download, who may open a download window.
- Profiles that already have Profile Lock PINs: their current PINs must be available on site.

#### On site

1. **Get the scripts onto the PC.** `git clone` the repo, or copy the `scripts/` and `playbooks/` folders. Brave must be installed per machine, and every profile must exist with its final name.
2. **Start your agent in the folder with `playbooks/` and `scripts/`** and give it the job in plain words, for example:

   ```text
   Read playbooks/profile-lock-setup.md and set up Profile Lock on this PC.
   Admin PIN: <digits>. Apply the browser lockdown.
   Defaults: downloads blocked, no allow list.
   Katharina: lock on, profile PIN <digits>, 5 min, downloads only from
   labor.example.at and https://portal.example.at/befunde/, download window 10 min.
   Praxis (Brave profile "Praxis") and Empfang (Brave profile "Rezeption"): no lock, no profile PIN,
   downloads blocked, no allow list, no download window.
   Gerhard's profile stays unmanaged.
   ```

3. **The agent does the rest, step by step:**

   | Step | Agent | You |
   |---|---|---|
   | Write the setup file | from `scripts/setup.example.json` (store ID already filled in; replacing its sample values, e.g. the default allow list), saved as UTF-8 | check names, PINs and sites per profile |
   | Dry run | `profile-lock-setup.ps1 -Install -SetupFile praxis.json -DryRun`: the plan per profile; errors never show PINs | read the plan |
   | Install (elevated) | with Brave closed completely, runs `-Install`: checks the file first, then writes the Brave policies (if the file has a `browser` section) and stores the setups | close Brave, confirm the Windows elevation prompt |
   | Check | starts Brave, checks `brave://extensions` and `brave://policy` | |
   | Open the profiles | `-Open` in a normal (not elevated) shell: opens each profile that has the extension on its setup; a profile marked "Not ready" gets it a minute later with the printed retry line (`-Only 'Empfang'`) | a profile without PINs applies its setup by itself; one with PINs asks for the current profile PIN (if locked), then the current admin PIN (or the profile PIN where there is none), then **Replace** |
   | Acceptance test | lock, idle time, downloads from listed and unlisted sites, the download window | |
   | Clean up | deletes the setup file (it holds the plain PINs); `-Status` shows what is stored | |

> [!TIP]
> Elevation is the one step the agent cannot do for you: Windows asks a human. If the elevated shell runs as a different admin account, the agent passes the shared user's Brave folder with `-UserDataDir` (the playbook covers it).

#### Later

- **Change one profile:** on its settings page.
- **Change several:** export each profile that has a setup from its settings page (PINs are not in plain text), build a new setup file from the exports, copy `unmanagedProfiles` unchanged, then dry run, `-Install`, `-Open`. `-Install` replaces the stored setups of the whole PC, so every Brave profile must again be a setup or unmanaged ([playbook](playbooks/profile-lock-setup.md#change-later)).
- **Add a profile:** [`brave-lockdown.md` → "Add a Brave profile later"](playbooks/brave-lockdown.md#add-a-brave-profile-later).
- **Forgotten PIN or removal:** `brave-lockdown.ps1 -Undo` uninstalls the extension and deletes all its PINs and settings ([playbook](playbooks/brave-lockdown.md#forgotten-pin--remove)).

### Deploy by hand

Without an agent, follow the same two playbooks yourself:

1. [`playbooks/brave-lockdown.md`](playbooks/brave-lockdown.md): `brave-lockdown.ps1 -Apply -ExtensionId kegbnhlcelkeemomidchbhmkfbajmanp` in an elevated PowerShell, then restart Brave.
2. In every profile: Profile Lock icon → Settings, set PINs, lock time and download rules. For a whole PC at once, use [`playbooks/profile-lock-setup.md`](playbooks/profile-lock-setup.md) with one setup file.

## Limits

- Without the force-install policy, anyone can remove the extension (right-click the icon). With it, removal needs an admin who changes the policy.
- The profile folder is readable by the shared OS account. Data at rest is not encrypted by this extension.
- The screen-lock trigger relies on the browser's idle API: Windows, macOS and ChromeOS report a locked screen; on Linux it depends on the desktop. The idle timer and the other triggers work everywhere.
- Bookmarks bar and address-bar suggestions stay visible while locked; Brave's new tab page can flash for a moment at startup.
- Other extensions' toolbar popups (e.g. a password manager) are not covered: give them their own PIN.
- Native side panels (reading list, bookmarks) are not covered. Brave's Leo AI, whose chat history would show there, is switched off by the Windows kit along with the other Brave extras; `-KeepBraveExtras` leaves them alone.
- Downloads that bypass the browser's download manager (Save Page As, saving an edited PDF from the viewer) may not be stopped; `DownloadRestrictions` does not cover them either. For a hard block use OS-level controls.
- A page with a "Leave site?" dialog keeps its cover but stays loaded until the dialog is answered.
- Unlock returns each tab to its page within one browser session. After a restart while locked, tabs open as new tab pages: no addresses are written to disk.
- The automated tests run Brave on Windows. Chrome, macOS and Linux use the same extension APIs but have had less testing; issue reports are welcome.

## Repository

| Path | What |
|---|---|
| `extension/` | The extension, no build step. `sw.js` holds the logic; `pages/` the lock page, popup and settings. |
| `scripts/brave-lockdown.ps1` | Windows kit: machine policies for Brave (force-install, no private or guest windows, DevTools off for the extension, Brave extras off). |
| `scripts/profile-lock-setup.ps1` | Windows kit: sets up every profile of a PC from one setup file (`scripts/setup.example.json`). |
| `playbooks/` | The on-site runbooks for the Windows kit, written so an agent can follow them. |
| `store/` | Store listing texts, privacy policy, permission justifications, store art. |
| `tests/` | `e2e.mjs` (end-to-end over CDP with a throwaway Brave), `lockdown.tests.ps1` and `setup.tests.ps1` (the scripts against scratch registry keys). |

## Develop

```text
npm test                  # E2E, headless (HEADED=1 to watch; elevated adds the policy path)
npm run test:policy       # lockdown script
npm run test:setup        # setup script
npm run pack              # dist/profile-lock-<version>.zip for the store
```

## Support

Profile Lock keeps a shared computer usable without handing every profile to everyone. Building and maintaining it takes time, even in the age of AI. If it helps you, consider sponsoring a beer, or try [PhraseVault](https://phrasevault.app), our text expander. You may enjoy it too.

[GitHub Sponsors](https://github.com/sponsors/realspqrk) · [Ko-fi](https://ko-fi.com/spqrk) · [PayPal](https://paypal.me/realSPQRK) · [Star the repo](https://github.com/realspqrk/spqrk-profile-lock)

Found a bug? Open an [issue](https://github.com/realspqrk/spqrk-profile-lock/issues) (no support or response time promised). Homepage: [spqrk.at/profile-lock](https://www.spqrk.at/profile-lock).

## License

[MIT](LICENSE). Made by [Gerhard Petermeir, SPQRK IT-Dienstleistungen](https://github.com/realspqrk).

Google Chrome and the Chrome Web Store are trademarks of Google LLC. Brave is a trademark of Brave Software, Inc. Profile Lock is independent and not affiliated with or endorsed by Google or Brave Software.

**Privacy:** the extension collects no personal data and sends nothing; settings and PIN hashes stay in the browser profile. Full text: [store/privacy.md](store/privacy.md), also at [spqrk.at/profile-lock/privacy](https://www.spqrk.at/profile-lock/privacy).

**Legal:** provided as is, without warranty of any kind; liability is excluded as far as the law allows. Profile Lock deters unauthorised use, it does not encrypt data (see [Limits](#limits)). Imprint: SPQRK IT-Dienstleistungen · Gerhard Petermeir, BA MSc · Haag 8, 8344 Bad Gleichenberg, Austria · office@spqrk.at · UID ATU69739438.

[cws]: https://chromewebstore.google.com/detail/kegbnhlcelkeemomidchbhmkfbajmanp
[release]: https://github.com/realspqrk/spqrk-profile-lock/releases/latest
[mv3]: https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3
[cws-badge]: https://img.shields.io/chrome-web-store/v/kegbnhlcelkeemomidchbhmkfbajmanp?label=Chrome%20Web%20Store&color=ca3f00
[cws-users-badge]: https://img.shields.io/chrome-web-store/users/kegbnhlcelkeemomidchbhmkfbajmanp?label=users
[release-badge]: https://img.shields.io/github/v/release/realspqrk/spqrk-profile-lock
[mit-badge]: https://img.shields.io/github/license/realspqrk/spqrk-profile-lock
[mv3-badge]: https://img.shields.io/badge/Manifest-V3-ca3f00
[browser-badge]: https://img.shields.io/badge/browser-Chrome%20%C2%B7%20Brave-ca3f00
[os-badge]: https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-blue
[i18n-badge]: https://img.shields.io/badge/UI-Deutsch%20%C2%B7%20English-555
[sponsor-badge]: https://img.shields.io/badge/sponsor-a%20beer-ea4aaa
