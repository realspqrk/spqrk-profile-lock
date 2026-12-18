Use when setting up Profile Lock on a practice PC from one setup file (all profiles, PINs, download exceptions), typically driven by an AI agent on site.

# Profile Lock setup (whole PC, one file)

## Before you start (checklist)
- [ ] Brave installed **per machine** (`C:\Program Files\BraveSoftware\…`), not per user.
- [ ] Profile Lock published on the Chrome Web Store (unlisted is fine) in a version with "Einrichtung" (1.0.0 or later); its **32-letter store ID**.
- [ ] Logged in as the **Windows user who uses Brave** (the shared practice account). Step 1 needs this user's PowerShell *elevated* ("Als Administrator ausführen", same account); step 2 needs a *normal* PowerShell of the same user.
- [ ] Every Brave profile exists and has its final name (profile menu, top right). Each one will either get a setup or be listed under `unmanagedProfiles`.
- [ ] Agreed with the practice: who gets which profile PIN, the admin PIN (only the admin knows it), lock times, download rules (which sites must always work, who may open a temporary download window).
- [ ] `scripts/` copied to the PC (`profile-lock-setup.ps1`, `brave-lockdown.ps1`). If PowerShell refuses to run them: `powershell -ExecutionPolicy Bypass -File .\profile-lock-setup.ps1 …` (or `Unblock-File .\*.ps1`).

## Steps
1. **Write the setup file** (start from `scripts/setup.example.json`; reference below). It holds plain PINs: keep it on this PC only, outside shared or synced folders.
2. **Check** (elevated PowerShell, writes nothing):
   `.\profile-lock-setup.ps1 -Install -SetupFile .\praxis.json -DryRun`
   The script stops on the first problem and names it (field, profile, entry number; never a PIN). The plan shows the Windows user and Brave data folder (must be the practice account's), one row per setup with its Brave profile folder, lock, whether each PIN is set, downloads, exceptions, and the profiles left unmanaged. Fix the file until the plan is right.
3. **Close Brave completely** (all windows, tray icon), then **install** (elevated):
   `.\profile-lock-setup.ps1 -Install -SetupFile .\praxis.json`
   It sets the browser policies (if the file has `browser`) and stores the setups, PINs as hashes, in the extension's admin policy. Nothing is written if any check fails.
4. **Start Brave once** and wait until the Profile Lock icon appears in the toolbar (the store install takes up to a minute). Check `brave://policy`: the "Profile Lock" section lists `profiles` without an error.
5. **Open the profiles** (normal PowerShell, *not* elevated, same Windows user):
   `.\profile-lock-setup.ps1 -Open -SetupFile .\praxis.json`
   One window per profile, on the Profile Lock settings page. "Not ready" profiles (extension not installed there yet) are opened plainly so Brave installs it; wait a minute, then repeat for them with `-Only 'Name'`.
6. **In each window** (check the Brave profile menu: is it the right profile?):
   - Profile without any PIN yet: the setup applies at once; the Einrichtung card shows "„<name> (Vorlage der Verwaltung)“ übernommen".
   - Profile that already has PINs: if it is locked, first the **current profile PIN** (lock page); then the settings ask for the **current admin PIN** (or the current profile PIN if it has no admin PIN); then the card shows the confirmation → **Ersetzen**. The new PINs from the file apply after that.
   - "Warte auf die Vorlage …" for more than a few seconds, then "nicht angekommen": Brave did not load the policy yet. Close Brave completely, start it, repeat step 5 for that profile.
7. **Acceptance test**, per profile (as a user, after closing and reopening Brave):
   - Locked profiles start locked; the profile PIN unlocks; the admin PIN does not.
   - A download from a site not on the list is cancelled with a notification.
   - A download from each listed site (lab portal etc.) works while unlocked.
   - Where a temporary window is allowed: it opens with the expected PIN and shows the expected end time; where it is not allowed, the popup does not offer it.
   - Settings open with the admin PIN (or the profile PIN where there is no admin PIN).
8. **Only now delete the setup file** (plain PINs). `.\profile-lock-setup.ps1 -Status` shows what is stored (no hashes) and the Brave profiles; what a profile applied shows on its settings page ("Zuletzt eingerichtet aus …").

Fallback without the policy (or for a single profile): settings page → Verwaltung → Einrichtung → "Datei importieren …" with the same setup file → choose the setup for *this* profile → "Übernehmen …" → check the profile menu → "Ersetzen". One window at a time.

## Setup file
```json
{
  "format": "spqrk-profile-lock-setup",
  "extensionId": "abcdefghijklmnopabcdefghijklmnop",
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
| `idleMin` | Lock after 1, 2, 5, 10, 15, 30 or 60 min unused | 5 |
| `adminPin` | 4–12 digits; guards the settings | none |
| `blockDownloads` | Cancel downloads (needs `adminPin` or `profilePin`) | false |
| `windowAllowed` / `windowMin` | Temporary download window, opened with the profile PIN; **without a profile PIN, with the admin PIN** (so whoever opens it needs the admin PIN: decide whether that is wanted). 5, 10, 15, 30 or 60 min | false / 10 |
| `allowList` | Download exceptions, a list: hosts (`labor.example.at`, covers subdomains) or URL prefixes (`https://portal.example.at/befunde/`); no `#`, no port on a bare host | [] |

Top level: `format` (required), `extensionId` (required unless `-ExtensionId`), `browser` (optional: `blockDangerousDownloads`, `allowNewProfiles`, `keepBraveExtras`, all true/false; leave it out to skip the browser policies), `defaults`, `profiles` (required), `unmanagedProfiles` (Brave profiles deliberately left without Profile Lock), `comment`. Unknown fields are refused, so a typo cannot silently change a setting.

`defaults` apply to every profile; a profile's own field wins (`"adminPin": null` removes a default PIN). Applying a setup **replaces** every setting of the profile; missing fields take the defaults above.

## Change later
Keep a current setup file for the PC (or rebuild it: export each profile from its settings page, "Gespeicherte Einstellungen exportieren", and put each export's `profile` object into `profiles` with a `name` and `braveProfile`). Then steps 2–8 again; profiles with PINs ask for the current ones before "Ersetzen". A file without `browser` leaves the browser policies as they are. For a single change, the settings page of that profile is simpler.

## Remove
- The stored setups (PIN hashes) only: `.\profile-lock-setup.ps1 -Clear -ExtensionId <ID>` (elevated). Profiles keep what they applied.
- Profile Lock entirely: `-Clear` as above, then `brave-lockdown.md` → Forgotten PIN / remove (`brave-lockdown.ps1 -Undo` removes the force-install and the browser policies it set; Brave then uninstalls the extension in every profile, deleting its PINs and settings).

## Notes
- The stored setups hold PIN hashes; every Windows user of the PC can read them, like the profiles' own storage. 4–12 digit PINs keep normal users out, not someone who copies the registry or the profile folder.
- An export (settings page) holds one profile's saved settings with PIN hashes; unsaved edits on the page are not in it.
- `-Scope User` stores the setups in HKCU (this Windows user only; still needs elevation: Windows protects `HKCU\Software\Policies`). It refuses a `browser` section, because browser policies are machine-wide.
