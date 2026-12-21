Use when installing Profile Lock on a shared Windows PC, removing it, or resetting a forgotten PIN.

# Brave lockdown (practice PC)

Prereqs: Brave installed per machine; Profile Lock's Chrome Web Store ID `kegbnhlcelkeemomidchbhmkfbajmanp` (the `<ID>` below). Admin PowerShell. Script: `scripts/brave-lockdown.ps1` (copy it to the PC; ASCII, PS 5.1).

## Install
1. Close Brave completely (all windows, tray icon).
2. `.\brave-lockdown.ps1 -Apply -ExtensionId <ID> -DryRun` → check the plan.
3. `.\brave-lockdown.ps1 -Apply -ExtensionId <ID> [-BlockDangerousDownloads] [-AllowNewProfiles] [-KeepBraveExtras]`
   Default also switches off the Brave extras a practice PC does not need: Leo AI (+ local AI), Rewards, Wallet, VPN, News, Talk, Playlist, email aliases, Wayback prompts, Web Discovery, P3A and stats ping. Shields, Sync, Speedreader stay. These apply machine-wide, to every profile, including the owner's.
4. Start Brave. Verify: `brave://policy` lists the values (status OK); `brave://extensions` shows Profile Lock "installed by your administrator", no Remove.
5. In **every** profile (labels below are the German UI; English: Settings, Profile PIN, Admin PIN, Always allow downloads from): toolbar icon → Einstellungen (faster for a whole PC: `profile-lock-setup.md`, one setup file for all profiles). Set per profile:
   - Owner profile (sensitive): Profil-PIN (owner), lock on, name, idle 5 min; downloads blocked + temporary window allowed (10 min); Admin-PIN (admin's).
   - Other profiles: Admin-PIN; downloads blocked; window off unless wanted; lock optional with the person's own PIN.
   - Where files must always come through (lab portal, practice software web portal): add the site under "Downloads immer erlauben von", one per line. A host covers its subdomains; prefer a URL prefix (`https://portal.example.at/befunde/`) when the site also serves other content.
6. Test as a user: restart Brave → owner profile locked; Ctrl+H / settings / new tab → lock page; download in a doctor profile → blocked notification.
7. Also give the password manager extension its own PIN/auto-lock (it is not covered by the lock page).

## Forgotten PIN / remove
1. Close Brave. `.\brave-lockdown.ps1 -Undo` → start Brave once: the extension is uninstalled in every profile and **all its PINs/settings are deleted**.
2. Verify the reset: `.\brave-lockdown.ps1 -Status` lists no forcelist entry marked `(ours)` or with the Profile Lock ID, and `brave://extensions` in the profile no longer shows Profile Lock. If the entry is still there (it was not added by this script), remove it by hand in `HKLM:\SOFTWARE\Policies\BraveSoftware\Brave\ExtensionInstallForcelist` after checking it is the Profile Lock ID.
3. To reinstall: close Brave, `-Apply` again, start, configure (step 5).

## Add a Brave profile later
1. `.\brave-lockdown.ps1 -Status`: look at `BrowserAddPersonEnabled`.
   - `-` (not set) or `1`: new profiles are allowed on this PC; skip to 2 and leave the policy alone (no `-NewProfiles Block` afterwards). If Brave still offers no "Add" in the profile menu, check `brave://policy` for the effective value before changing anything.
   - `0 (set by this script …)`: elevated `.\brave-lockdown.ps1 -NewProfiles Allow`, close Brave completely, start it.
   - `0` without "set by this script": another tool blocks new profiles; ask whoever manages it.
2. Create the profile in Brave (profile menu → Add). Open it and check `brave://extensions`: Profile Lock installed, enabled (it can take a minute).
3. If you lifted the block in 1: elevated `.\brave-lockdown.ps1 -NewProfiles Block`, close Brave completely, start it, and check with `-Status` that it shows `0 (set by this script …)` again.
4. Set up **only the new profile**: in that profile, Profile Lock icon (or the puzzle-piece menu) → Einstellungen, set it as in step 5 above, or import a one-profile setup file there (Einrichtung → „Datei importieren …“, then „Übernehmen …“, check the profile menu, „Ersetzen“). Do not run `profile-lock-setup.ps1 -Install` with a file naming only the new profile: it would replace the stored setups of the whole PC with that one.
5. Close and reopen Brave, then run the acceptance checks for that profile (`profile-lock-setup.md` step 7).

## Status
`.\brave-lockdown.ps1 -Status` (no admin needed).

## Notes
- Policies are machine-wide (HKLM): every Windows user and every Brave profile on the PC.
- A self-hosted CRX cannot be force-installed on a non-domain-joined PC; the store is the only route.
- The script records every value it writes, with the value before, under `HKLM:\SOFTWARE\SPQRK\ProfileLock\Lockdown`. Stricter existing values (e.g. `DownloadRestrictions=3`) are kept and not recorded. Undo restores only what it recorded and leaves changed values alone (warning). Re-running `-Apply` without a switch gives back what that switch had set.
- Changing the extension ID (e.g. a re-published listing): `-Undo` first, then `-Apply -ExtensionId <new>`; the script refuses otherwise.
