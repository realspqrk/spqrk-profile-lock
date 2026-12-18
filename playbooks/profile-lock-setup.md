Use when setting up Profile Lock on a practice PC from one setup file (all profiles, PINs, download exceptions), typically driven by an AI agent on site.

# Profile Lock setup (whole PC, one file)

Prereqs: Brave installed; the Brave profiles exist (one per person or role, named as in the file); Profile Lock's store ID; an **elevated** PowerShell; `scripts/` copied to the PC (`profile-lock-setup.ps1`, `brave-lockdown.ps1`; ASCII, PS 5.1).

## Steps
1. Write the setup file (start from `scripts/setup.example.json`; reference below). Keep it out of shared folders: it holds plain PINs.
2. `.\profile-lock-setup.ps1 -SetupFile .\praxis.json -DryRun` → check the plan: browser policies, one line per profile with its Brave profile folder, missing profiles named.
3. Close Brave completely (all windows, tray icon) when the file has a `browser` section (policies need a restart).
4. `.\profile-lock-setup.ps1 -SetupFile .\praxis.json -Open`
   - runs `brave-lockdown.ps1 -Apply` with the `browser` switches (force-install, no private/guest windows, Brave extras off …),
   - writes the setups, PINs as PBKDF2 hashes, into the extension's admin policy (`HKLM\SOFTWARE\Policies\BraveSoftware\Brave\3rdparty\extensions\<ID>\policy\profiles`),
   - opens each Brave profile once on the extension's settings page with `?setup=<name>`.
5. Check each opened window: "Vorlage „<name>“ übernommen." A profile that already has a PIN shows the PIN prompt first, then "Übernehmen" (twice: confirm). If a window shows an error page because the extension was still installing, it reloads by itself once the extension is in; otherwise close it and run step 4 again.
6. Delete the setup file (plain PINs). `.\profile-lock-setup.ps1 -Status` shows what is stored (no hashes) and the Brave profiles.
7. Test as a user (see `brave-lockdown.md` step 6).

Fallback without the policy (or for one profile): settings page → Verwaltung → Einrichtung → "Datei importieren …" with the same setup file → pick the profile → "Übernehmen" twice.

## Setup file
```json
{
  "format": "spqrk-profile-lock-setup",
  "extensionId": "<32 letters a-p>",
  "browser": { "blockDangerousDownloads": true, "allowNewProfiles": false, "keepBraveExtras": false },
  "defaults": { "adminPin": "908172", "blockDownloads": true },
  "profiles": [ { "name": "Katharina", "braveProfile": "Katharina", "lockEnabled": true, "profilePin": "2468", ... } ]
}
```
| Field (per profile, or in `defaults`) | Meaning | Default |
|---|---|---|
| `name` | Setup name (required, unique; shown on the settings page) | — |
| `braveProfile` | Brave profile name as in the profile menu, or its folder (`Default`, `Profile 2`) | `name` |
| `label` | Name on the lock screen (≤ 40 chars) | "" |
| `lockEnabled` | PIN lock on (needs `profilePin`) | false |
| `profilePin` | 4–12 digits, or an exported PIN record | none |
| `idleMin` | Lock after 1, 2, 5, 10, 15, 30, 60 min unused | 5 |
| `adminPin` | 4–12 digits; guards the settings | none |
| `blockDownloads` | Cancel downloads (needs `adminPin` or `profilePin`) | false |
| `windowAllowed` / `windowMin` | Temporary download window with the profile PIN; 5, 10, 15, 30, 60 min | false / 10 |
| `allowList` | Download exceptions: hosts (`labor.example.at`, covers subdomains) or URL prefixes (`https://portal.example.at/befunde/`); no `#` | [] |

`defaults` apply to every profile; a profile's own field wins (`"adminPin": null` removes a default PIN). Applying a setup **replaces** every setting of the profile; missing fields take the defaults above. `browser` maps to `brave-lockdown.ps1` switches; leave it out to skip the policies.

## Change later
Edit the file, run step 4 again: profiles with an admin PIN ask for it before "Übernehmen". Or change one profile on its settings page.

## Remove the setups
`.\profile-lock-setup.ps1 -Clear -ExtensionId <ID>` removes the stored setups; profiles keep what they applied. To remove Profile Lock itself: `brave-lockdown.md` → Forgotten PIN / remove.

## Notes
- The policy holds PIN hashes; every Windows user of the PC can read them, like the profiles' own storage. 4–12 digit PINs keep normal users out, not someone who copies the registry or the profile folder.
- Export (settings page → Exportieren) writes one profile as a file with PIN hashes; import it on another PC, or put its `profile` object into a setup file's `profiles` (add `name`).
- `-Scope User` writes to HKCU instead (this Windows user only; still needs elevation, Windows protects `HKCU\Software\Policies`).
