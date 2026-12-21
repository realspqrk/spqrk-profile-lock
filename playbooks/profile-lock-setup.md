Use when setting up Profile Lock with Brave on a shared Windows PC from one setup file (all profiles, PINs, download exceptions), typically driven by an AI agent on site. On macOS or Linux, or with Chrome: force-install by policy as in [the README](../README.md#force-install-by-policy) and import the same setup file on each profile's settings page ("Fallback without the policy", below the steps).

# Profile Lock setup (whole PC, one file)

## Before the visit
- [ ] Store ID of Profile Lock: `kegbnhlcelkeemomidchbhmkfbajmanp` ([Chrome Web Store](https://chromewebstore.google.com/detail/kegbnhlcelkeemomidchbhmkfbajmanp); already in `scripts/setup.example.json`).
- [ ] Agreed with the practice: who gets which profile PIN, the admin PIN (only the admin knows it), lock times, download rules (which sites must always work, who may open a temporary download window).
- [ ] **Profiles that already have Profile Lock PINs:** each needs its current PINs during the visit (profile PIN if it is locked, then the admin PIN, or the profile PIN where there is no admin PIN). Make sure whoever holds them is there or has told you. A forgotten PIN means `brave-lockdown.md` → Forgotten PIN, which resets Profile Lock in **every** profile of the PC: decide that before you start, not halfway through.

## On site (checklist)
- [ ] Brave installed **per machine** (`C:\Program Files\BraveSoftware\…`), not per user.
- [ ] You know the **Windows user who uses Brave** (the shared practice account) and how you get an elevated PowerShell:
  - *Same account is an admin* (usual when the shared practice account is a local administrator): "Als Administrator ausführen" from that account. Brave's data folder is found by itself.
  - *Elevation asks for a different admin account*: the elevated shell runs as that account, so pass the practice user's Brave folder to `-Install`: `-UserDataDir 'C:\Users\<practice user>\AppData\Local\BraveSoftware\Brave-Browser\User Data'` (check the path in the practice user's Explorer). `-Open` then runs in the practice user's own normal PowerShell *without* `-UserDataDir`.
- [ ] Every Brave profile exists and has its final name (profile menu, top right). Each one either gets a setup or goes under `unmanagedProfiles`.
- [ ] `scripts/` copied to the PC (`profile-lock-setup.ps1`, `brave-lockdown.ps1`). If PowerShell refuses to run them: `powershell -ExecutionPolicy Bypass -File .\profile-lock-setup.ps1 …` (or `Unblock-File .\*.ps1`).

## Steps
1. **Write the setup file** (start from `scripts/setup.example.json`, which already has the store ID; reference below). Save it as UTF-8 (UTF-16 from PowerShell's `Out-File` works too, in the script and in the settings page). It holds plain PINs: keep it on this PC only, outside shared or synced folders.
2. **Check** (elevated PowerShell, writes nothing):
   `.\profile-lock-setup.ps1 -Install -SetupFile .\praxis.json -DryRun`
   (Elevated as a different admin account: add the `-UserDataDir …` from the checklist here and in step 3.)
   The script stops on the first problem and names it (field, profile, entry number; never a PIN). The plan shows the Windows user and Brave data folder (must be the practice user's), one row per setup with its Brave profile folder, lock, whether each PIN is set, downloads, exceptions, and the profiles without a setup from this file. Fix the file until the plan is right.
   - *A profile is missing and new profiles are blocked* (an earlier run): `.\brave-lockdown.ps1 -NewProfiles Allow` (elevated; changes only that one policy), restart Brave, create the profile, `.\brave-lockdown.ps1 -NewProfiles Block`, check again. If it refuses, another tool set the block: ask whoever manages it.
3. **Close Brave completely** (all windows, tray icon), then **install** (elevated):
   `.\profile-lock-setup.ps1 -Install -SetupFile .\praxis.json`
   It sets the browser policies (if the file has `browser`) and stores the setups, PINs as hashes, in the extension's admin policy. Nothing is written if any check fails. It also records which Brave folder each setup is for. From now on **do not change the file or the Brave profiles** until step 6 is done: `-Open` refuses a file, a profile folder or a data folder that differs from what step 3 checked (then run step 3 again).
4. **Start Brave once** (as the practice user) and check, in any profile:
   - `brave://extensions`: Profile Lock with the store ID, the expected version, enabled, marked as installed by the administrator/organisation (the exact German wording depends on the Brave version; the icon may sit in the puzzle-piece menu, not the toolbar).
   - `brave://policy` → „Richtlinien neu laden“: the "Profile Lock" section lists `profiles` without an error.
   If the extension is missing after a few minutes: check `ExtensionInstallForcelist` in `brave://policy` (store ID right?) and that the PC can reach the Chrome Web Store.
5. **Open the profiles** (the practice user's normal PowerShell, *not* elevated):
   `.\profile-lock-setup.ps1 -Open -SetupFile .\praxis.json`
   Each profile gets a Profile Lock settings tab (in its existing window if that profile is already open). "Not ready" profiles (extension not installed there yet) are opened plainly so Brave installs it; wait a minute, then run the printed `-Only` command.
6. (Button names below are the German UI; English: Setup, Import file …, Apply …, Replace.) **In each settings tab** (check the Brave profile menu: is it the right profile?). The page scrolls to the Einrichtung card:
   - Profile without any PIN yet: the setup applies at once; the card shows "„<name> (Vorlage der Verwaltung)“ übernommen". Exceptions: if settings were saved or reset for that profile while the page waited (in this or another tab), or the setup arrived only after the 60 seconds (e.g. the PC slept), it shows the current settings and asks first, with the reason → **Ersetzen** if the file's setup should win. If the settings change again before you click, it asks again. Unsaved input in that tab is never overwritten by this; the confirmation then says the form is not the saved state.
   - If the page suddenly asks for a PIN while waiting (someone set an admin PIN meanwhile): enter it; the setup continues after that with the confirmation.
   - Profile that already has PINs: if it is locked, first the **current profile PIN** (lock page); then the settings ask for the **current admin PIN** (or the current profile PIN if it has no admin PIN); then the card shows the confirmation → **Ersetzen**. The new PINs from the file apply after that.
   - "Warten auf die Vorlage …": Brave has not loaded the policy yet; the page keeps checking for up to 60 seconds, then says "nicht angekommen". Then: `brave://policy` → „Richtlinien neu laden“, and repeat that one profile (below).
   - An error page instead of the settings: the extension is not (yet) installed or enabled in that profile; see step 4, then repeat that one profile.
   - Repeat one profile: `.\profile-lock-setup.ps1 -Open -SetupFile .\praxis.json -Only 'Empfang'`. `-Only` takes the setup's `name` from the file (case-sensitive), not the Brave profile name; `-Open` prints the names and the exact command at the end.
7. **Acceptance test**, for each profile this file set up, after closing and reopening Brave, with a harmless test file (e.g. a small PDF) from a site **not** on the list and one from each listed site:

   Go by the effective settings in the plan from step 2 (e.g. a download window only exists where downloads are blocked). Brave's own policy can block a file too (`DownloadRestrictions`, e.g. dangerous file types; Brave then names the reason in its download list, not Profile Lock): use a harmless file (PDF), and if Brave still blocks it although Profile Lock allows it, note the effective value in `brave://policy` and settle it with whoever owns that policy before accepting the lab workflow.

   | Effective setting | Check |
   |---|---|
   | Lock on | Profile starts locked; its profile PIN unlocks, the admin PIN does not. Optional: after the idle time unused, it locks again. |
   | Lock off | Profile opens without a PIN. |
   | Downloads blocked | Off-list file is cancelled with a Profile Lock notification. Each listed site downloads while unlocked. |
   | Downloads allowed | Off-list file downloads (if Brave itself blocks it, that is the browser policy, e.g. a dangerous file type, not Profile Lock). |
   | Download window | Popup offers „Downloads 10 min erlauben“ (the number is that profile's window minutes from the plan); after the expected PIN (profile PIN, or the admin PIN where there is none) it shows „Erlaubt bis …“ and „Freigegeben. Die Datei jetzt erneut herunterladen.“; start the off-list file again and it downloads; after "Downloads jetzt sperren" (or the time) it is cancelled again. |
   | Blocked, no window | Popup offers no download window ("Downloads sind in diesem Profil gesperrt …"). |
   | Settings PIN | Admin PIN set: settings open with it, not with the profile PIN. Only a profile PIN: settings open with that. No PIN at all: settings open without a PIN (only sensible for profiles without lock and block). |

8. **Only now delete the setup file** (plain PINs). `.\profile-lock-setup.ps1 -Status` shows what is stored (no hashes) and the Brave profiles; what a profile applied shows on its settings page ("Zuletzt eingerichtet aus …").

Fallback without the policy (or for a single profile): settings page → Verwaltung → Einrichtung → "Datei importieren …" with the same setup file → choose the setup for *this* profile → "Übernehmen …" → check the profile menu → "Ersetzen". One window at a time.

## Setup file
```json
{
  "format": "spqrk-profile-lock-setup",
  "extensionId": "kegbnhlcelkeemomidchbhmkfbajmanp",
  "browser": { "blockDangerousDownloads": true, "allowNewProfiles": false, "keepBraveExtras": false },
  "defaults": { "adminPin": "908172", "blockDownloads": true },
  "profiles": [
    { "name": "Katharina", "braveProfile": "Katharina", "label": "Katharina", "lockEnabled": true, "profilePin": "2468", "idleMin": 5, "windowAllowed": true, "windowMin": 10, "allowList": ["labor.example.at"] },
    { "name": "Praxis", "braveProfile": "Praxis", "label": "Praxis" }
  ],
  "unmanagedProfiles": ["Gerhard"]
}
```
| Field (per profile, or in `defaults`) | Meaning | Default |
|---|---|---|
| `name` | Setup name (required, unique; shown on the settings page) | — |
| `braveProfile` | Brave profile: folder (`Default`, `Profile 2`) or name as in the profile menu; a folder wins, a name must be unique | `name` |
| `label` | Name on the lock screen (≤ 40 chars) | "" |
| `lockEnabled` | PIN lock on (needs `profilePin`) | false |
| `profilePin` | 4–12 digits 0–9 (as text: `"2468"`), or an exported PIN record | none |
| `idleMin` | Lock after 1, 2, 5, 10, 15, 30, 60, 120, 240 or 480 min unused, or `0` for never (no idle lock; screen lock, last window closed, browser restart, the toolbar button and Alt+Shift+L still lock) | 5 |
| `adminPin` | 4–12 digits; guards the settings | none |
| `blockDownloads` | Cancel downloads (needs `adminPin` or `profilePin`) | false |
| `windowAllowed` / `windowMin` | Temporary download window, opened with the profile PIN; **without a profile PIN, with the admin PIN** (so whoever opens it needs the admin PIN: decide whether that is wanted). 5, 10, 15, 30 or 60 min | false / 10 |
| `allowList` | Download exceptions, a list, one entry per item: hosts (`labor.example.at`, covers subdomains) or URL prefixes (`https://portal.example.at/befunde/`); no `#`, no port on a bare host | [] |

Top level: `format` (required), `extensionId` (required unless `-ExtensionId`), `browser` (optional: `blockDangerousDownloads`, `allowNewProfiles`, `keepBraveExtras`, all true/false; leave it out to skip the browser policies), `defaults`, `profiles` (required), `unmanagedProfiles`, `comment`. Field names are case-sensitive and unknown fields are refused, so a typo cannot silently change a setting.

`unmanagedProfiles` lists Brave profiles this file gives **no setup**. They are not exempt: the browser policies apply to every profile, and Profile Lock is installed there too, keeping whatever that profile had (nothing, if it is new).

`defaults` apply to every profile; a profile's own field wins (`"adminPin": null` removes a default PIN). Applying a setup **replaces** every setting of the profile; missing fields take the defaults above.

## Change later
Do not keep the plain-PIN file. For a change, build a new file: export each profile that already has a setup from its settings page ("Gespeicherte Einstellungen exportieren"; PINs only as hashes), put each export's `profile` object into `profiles` with a `name` and `braveProfile`, copy `unmanagedProfiles` unchanged, change what is needed (a new PIN as plain digits). Then steps 2–8; profiles with PINs ask for the current ones before "Ersetzen". A file without `browser` leaves the browser policies as they are. For a single change, the settings page of that profile is simpler.

## Add a profile later
See `brave-lockdown.md` → "Add a Brave profile later" (new profiles may be blocked, and only that profile is set up). For the script route, the file must again account for **every** Brave profile of the PC, each as a setup or under `unmanagedProfiles` (setups rebuilt from exports, see Change later): `-Install` replaces the stored setups of the whole PC.

## Scope
The default stores the setups for the whole PC (`HKLM`). `-Scope User` stores them for the Windows user who runs the elevated shell (`HKCU`; still elevated, Windows protects `HKCU\Software\Policies`): only when that is the Brave user itself. With a separate admin account use the default (the script refuses `-Scope User` with another user's `-UserDataDir`). `-Scope User` also refuses a `browser` section, because browser policies are machine-wide. Use the same `-Scope` for every command of that setup: `-Install`, `-Open`, `-Status`, `-Clear` (the printed follow-up commands carry it).

## Remove
- The stored setups (PIN hashes and the folder record) only: `.\profile-lock-setup.ps1 -Clear -ExtensionId <ID>` (elevated; add `-Scope User` if installed that way). Profiles keep what they applied.
- Profile Lock entirely: `-Clear` as above, then `brave-lockdown.md` → Forgotten PIN / remove (`brave-lockdown.ps1 -Undo` removes the force-install and the browser policies it set; Brave then uninstalls the extension in every profile, deleting its PINs and settings).

## Notes
- The stored setups hold PIN hashes; every Windows user of the PC can read them, like the profiles' own storage. 4–12 digit PINs keep normal users out, not someone who copies the registry or the profile folder.
- An export (settings page) holds one profile's saved settings with PIN hashes; unsaved edits on the page are not in it.
