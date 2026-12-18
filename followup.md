# Follow-up

## TOC
- Open

## Open
**policy, real-brave, verify** — Verify the policy set against a real Brave once the store ID exists (forcelist install, Remove greyed out, DevTools blocked on the lock page, no private/guest windows). Needs an admin shell on a test PC.
**headed, verify** — On a headed test PC: "Leave site?" page during lock (cover stays, retry on activation), Save Page As / PDF viewer save / drag-out while downloads are blocked, Leo side panel while locked, two profiles with input only in one (focus-based lock).
**license, public** — Pick a license (MIT?) before making the repo/listing public.
**i18n, public** — Before going public: review the English copy and screenshots in English.
**brave-extras, verify** — On the test PC check brave://policy shows the 13 Brave extras as OK (no 'unknown policy'), and Leo/Wallet/Rewards/VPN/News icons are gone in every profile.
**setup-policy, verify (elevated)** — Run `npm test` once in an elevated shell: it then also tests the setup script's policy path (`?setup=` link with real managed storage, HKCU, cleaned up). Not yet run: this session was not elevated. On the practice PC, check `brave://policy` → "Profile Lock" section shows `profiles` without errors.
**setup-first-install, verify** — Practice PC, first `-Open` right after the force-install: if a profile shows an error page because the extension was still installing, confirm it reloads itself (sw.js init reloads `?setup=` tabs) or re-run `-Open`.
