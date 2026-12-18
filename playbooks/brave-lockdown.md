Use when installing Profile Lock on a shared Windows PC, removing it, or resetting a forgotten PIN.

# Brave lockdown (practice PC)

Prereqs: Brave installed per machine; Profile Lock published (unlisted) on the Chrome Web Store; its 32-char ID. Admin PowerShell. Script: `scripts/brave-lockdown.ps1` (copy it to the PC; ASCII, PS 5.1).

## Install
1. Close Brave completely (all windows, tray icon).
2. `.\brave-lockdown.ps1 -Apply -ExtensionId <ID> -DryRun` → check the plan.
3. `.\brave-lockdown.ps1 -Apply -ExtensionId <ID> [-BlockDangerousDownloads] [-AllowNewProfiles]`
4. Start Brave. Verify: `brave://policy` lists the values (status OK); `brave://extensions` shows Profile Lock "installed by your administrator", no Remove.
5. In **every** profile: toolbar icon → Einstellungen. Set per profile:
   - Owner profile (sensitive): Profil-PIN (owner), lock on, name, idle 5 min; downloads blocked + temporary window allowed (10 min); Admin-PIN (admin's).
   - Other profiles: Admin-PIN; downloads blocked; window off unless wanted; lock optional with the person's own PIN.
6. Test as a user: restart Brave → owner profile locked; Ctrl+H / settings / new tab → lock page; download in a doctor profile → blocked notification.
7. Also give the password manager extension its own PIN/auto-lock (it is not covered by the lock page).

## Forgotten PIN / remove
1. Close Brave. `.\brave-lockdown.ps1 -Undo -ExtensionId <ID>` → start Brave once: the extension is uninstalled in every profile and **all its PINs/settings are deleted**.
2. To reinstall: close Brave, `-Apply` again, start, configure (step 5).

## Status
`.\brave-lockdown.ps1 -Status` (no admin needed).

## Notes
- Policies are machine-wide (HKLM): every Windows user and every Brave profile on the PC.
- A self-hosted CRX cannot be force-installed on a non-domain-joined PC; the store is the only route.
- Undo removes only the values this script manages and only this extension's forcelist entry.
