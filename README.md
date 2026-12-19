<div align="center">

<img src="extension/icons/icon.svg" width="104" alt="Profile Lock logo: a white padlock on an orange rounded square">

# Profile Lock

### A PIN and a download guard for Brave profiles on a shared Windows login.

A Manifest V3 extension for [Brave][brave] and Chromium, with a policy script that force-installs it (normal users cannot remove it) and a setup script your AI agent runs on site.

[![License: MIT][mit-badge]](LICENSE)
[![Manifest V3][mv3-badge]][mv3]
[![Brave · Chromium][brave-badge]][brave]
[![Windows 10/11][win-badge]](playbooks/brave-lockdown.md)
[![German · English][i18n-badge]](extension/_locales)

**[Deploy with an AI agent](#deploy-on-site-with-an-ai-agent)** · [What it does](#what-it-does) · [Setup playbook](playbooks/profile-lock-setup.md) · [Lockdown playbook](playbooks/brave-lockdown.md) · [Limits](#limits)

</div>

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

Several people share one Windows account, each with their own Brave profile. Anyone at the PC can open anyone's profile: mail, bank, patient portal. **Profile Lock** puts a PIN in front of the profiles you choose and can cancel new downloads, except from allow-listed sites while the profile is unlocked, or during a short window a PIN opens. A locked profile never downloads. A policy script force-installs it, so normal users cannot remove it.

It was built for a veterinary practice where the doctors share one Windows login. It is a deterrent against normal users, not encryption (see [Limits](#limits)).

> [!NOTE]
> Deployment needs the extension on the Chrome Web Store (unlisted is enough): Brave's admin policy installs it by its 32-letter store ID. The store ID is not in this repo yet. Free under the MIT license; donations welcome ([Support](#support)).

## What it does

| Feature | Behaviour |
|---|---|
| Profile lock | Off until set up. When on, every tab (web pages, `brave://` pages, `file://`, other extension pages) shows the lock page until the profile PIN is entered. Locks after every browser start, after 1, 2, 5, 10, 15, 30 or 60 min without input on the PC or with this profile out of focus, on Windows screen lock and when the profile's last window closes. Open pages get an opaque cover first; the lock URL never shows the original address. |
| Download guard | Off until set up. When on, cancels each download as it starts (one already running finishes). Allow-listed sites always work while unlocked: a host covers its subdomains, a URL prefix matches the start of an address; both are checked against the file, its final address and the page that started the download. A PIN (the profile PIN, or the admin PIN where there is none) opens all downloads for 5, 10, 15, 30 or 60 min; the window closes on its own, on lock and on restart. A locked profile never downloads. Errors fail closed. |
| Settings guard | The admin PIN, if set, is the only PIN that opens the settings, so someone who knows only the profile PIN cannot loosen the download guard. Without an admin PIN, the profile PIN opens them; with no PIN at all, they open without one. Access belongs to the one settings tab that entered the PIN and ends when it closes or reloads, on lock, or after 10 min. |
| Setup | One file covers every Brave profile on the PC: each one gets settings, PINs (stored as PBKDF2 hashes) and download exceptions, or is listed as unmanaged and left as it is. Delivered through the extension's admin policy. The settings page also exports a profile and imports one. |
| Lockdown | `brave-lockdown.ps1` force-installs the extension and blocks private and guest windows, DevTools for the extension, new profiles and the Brave extras (Leo, Wallet, Rewards, VPN, News …). |
| Brute force | 5 misses, then 30 s doubling up to 15 min, counted separately for the profile PIN and the admin PIN. |
| UI | German and English (browser language), light and dark, SPQRK orange `#ca3f00`. |

## Deploy on site with an AI agent

The fast route: copy the repo to the practice PC, start your local coding agent (Claude Code, Codex, …) in it and let it follow [`playbooks/profile-lock-setup.md`](playbooks/profile-lock-setup.md). The playbook is written for an agent: every step is a command plus what to check. The setup script checks the whole file (PIN format, allow list, profile mapping, extension ID) and writes nothing if a check fails. It cannot tell whether a PIN went to the right person: that check is yours.

### Before the visit

- Profile Lock published on the Chrome Web Store (unlisted is enough) and its **32-letter store ID**.
- Agreed with the practice: who gets which profile PIN, the admin PIN (only the admin knows it), lock times, which sites must always download, who may open a download window.
- Profiles that already have Profile Lock PINs: their current PINs must be available on site.

### On site

1. **Get the scripts onto the PC.** `git clone` the repo, or copy the `scripts/` and `playbooks/` folders. Brave must be installed per machine, and every profile must exist with its final name.
2. **Start your agent in the folder with `playbooks/` and `scripts/`** and give it the job in plain words, for example:

   ```text
   Read playbooks/profile-lock-setup.md and set up Profile Lock on this PC.
   Store ID: <32 letters>. Admin PIN: <digits>. Apply the browser lockdown.
   Defaults: downloads blocked, no allow list.
   Katharina: lock on, profile PIN <digits>, 5 min, downloads only from
   labor.example.at and https://portal.example.at/befunde/, download window 10 min.
   Praxis and Empfang (Brave profile "Rezeption"): no lock, no profile PIN,
   downloads blocked, no allow list, no download window.
   Gerhard's profile stays unmanaged.
   ```

3. **The agent does the rest, step by step:**

   | Step | Agent | You |
   |---|---|---|
   | Write the setup file | from `scripts/setup.example.json` (replacing its sample values, e.g. the default allow list), saved as UTF-8 | check names, PINs and sites per profile |
   | Dry run | `profile-lock-setup.ps1 -Install -SetupFile praxis.json -DryRun`: the plan per profile; errors never show PINs | read the plan |
   | Install (elevated) | with Brave closed completely, runs `-Install`: checks the file first, then writes the Brave policies (if the file has a `browser` section) and stores the setups | close Brave, confirm the Windows elevation prompt |
   | Check | starts Brave, checks `brave://extensions` and `brave://policy` | |
   | Open the profiles | `-Open` in a normal (not elevated) shell: opens each profile that has the extension on its setup; a profile marked "Not ready" gets it a minute later with the printed retry line (`-Only 'Empfang'`) | a profile without PINs applies its setup by itself; one with PINs asks for the current profile PIN (if locked), then the current admin PIN (or the profile PIN where there is none), then **Ersetzen** |
   | Acceptance test | lock, idle time, downloads from listed and unlisted sites, the download window | |
   | Clean up | deletes the setup file (it holds the plain PINs); `-Status` shows what is stored | |

> [!TIP]
> Elevation is the one step the agent cannot do for you: Windows asks a human. If the elevated shell runs as a different admin account, the agent passes the practice user's Brave folder with `-UserDataDir` (the playbook covers it).

### Later

- **Change one profile:** on its settings page.
- **Change several:** export each profile that has a setup from its settings page (PINs are not in plain text), build a new setup file from the exports, copy `unmanagedProfiles` unchanged, then dry run, `-Install`, `-Open`. `-Install` replaces the stored setups of the whole PC, so every Brave profile must again be a setup or unmanaged ([playbook](playbooks/profile-lock-setup.md#change-later)).
- **Add a profile:** [`brave-lockdown.md` → "Add a Brave profile later"](playbooks/brave-lockdown.md#add-a-brave-profile-later).
- **Forgotten PIN or removal:** `brave-lockdown.ps1 -Undo` uninstalls the extension and deletes all its PINs and settings ([playbook](playbooks/brave-lockdown.md#forgotten-pin--remove)).

## Deploy by hand

Without an agent, follow the same two playbooks yourself:

1. [`playbooks/brave-lockdown.md`](playbooks/brave-lockdown.md): `brave-lockdown.ps1 -Apply -ExtensionId <ID>` in an elevated PowerShell, then restart Brave.
2. In every profile: Profile Lock icon → Einstellungen, set PINs, lock time and download rules. For a whole PC at once, use [`playbooks/profile-lock-setup.md`](playbooks/profile-lock-setup.md) with one setup file.

## Limits

- Without the force-install policy, anyone can remove the extension (right-click the icon). With it, removal needs an admin who edits the registry.
- The profile folder is readable by the shared Windows account. Data at rest is not encrypted by this extension.
- Bookmarks bar and address-bar suggestions stay visible while locked; Brave's new tab page can flash for a moment at startup.
- Other extensions' toolbar popups (e.g. a password manager) are not covered: give them their own PIN.
- Native side panels (reading list, bookmarks) are not covered. Leo AI, whose chat history would show there, is switched off by the policy script along with the other Brave extras; `-KeepBraveExtras` leaves them alone.
- Downloads that bypass Chromium's download manager (Save Page As, saving an edited PDF from the viewer) may not be stopped; `DownloadRestrictions` does not cover them either. For a hard block use OS-level controls.
- A page with a "Leave site?" dialog keeps its cover but stays loaded until the dialog is answered.
- Unlock returns each tab to its page within one browser session. After a restart while locked, tabs open as new tab pages: no addresses are written to disk.

## Repository

| Path | What |
|---|---|
| `extension/` | The extension, no build step. `sw.js` holds the logic; `pages/` the lock page, popup and settings. |
| `scripts/brave-lockdown.ps1` | Machine policies: force-install, no private or guest windows, DevTools off for the extension, Brave extras off. |
| `scripts/profile-lock-setup.ps1` | Sets up every profile of a PC from one setup file (`scripts/setup.example.json`). |
| `playbooks/` | The on-site runbooks, written so an agent can follow them. |
| `store/` | Store listing texts, privacy policy, permission justifications. |
| `tests/` | `e2e.mjs` (end-to-end over CDP with a throwaway Brave), `lockdown.tests.ps1` and `setup.tests.ps1` (the scripts against scratch registry keys). |

## Develop

```text
npm test                  # E2E, headless (HEADED=1 to watch; elevated adds the policy path)
npm run test:policy       # lockdown script
npm run test:setup        # setup script
npm run pack              # dist/profile-lock-<version>.zip for the store
```

## Support

Profile Lock is free. If it helps you, please consider a voluntary contribution. Even in the age of AI, building and maintaining it takes a lot of time. Or try [PhraseVault](https://phrasevault.app), our text expander; you may enjoy it too.

[GitHub Sponsors](https://github.com/sponsors/realspqrk) · [Ko-fi](https://ko-fi.com/spqrk) · [PayPal](https://paypal.me/realSPQRK)

## License & legal

[MIT](LICENSE). Made by [Gerhard Petermeir, SPQRK IT-Dienstleistungen](https://github.com/realspqrk).

**No warranty:** provided as is; liability is excluded as far as the law allows. Profile Lock deters unauthorised use, it does not encrypt data (see [Limits](#limits)).

**Privacy:** the extension collects no personal data and sends nothing; settings and PIN hashes stay in the browser profile. Full text: [store/privacy.md](store/privacy.md).

**Imprint:** SPQRK IT-Dienstleistungen · Gerhard Petermeir, BA MSc · Haag 8, 8344 Bad Gleichenberg, Austria · office@spqrk.at · UID ATU69739438.

[brave]: https://brave.com
[mv3]: https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3
[mit-badge]: https://img.shields.io/badge/License-MIT-555
[mv3-badge]: https://img.shields.io/badge/Manifest-V3-ca3f00
[brave-badge]: https://img.shields.io/badge/Brave%20%C2%B7%20Chromium-supported-ca3f00
[win-badge]: https://img.shields.io/badge/Windows-10%20%2F%2011-0078d4
[i18n-badge]: https://img.shields.io/badge/UI-Deutsch%20%C2%B7%20English-555
