# Follow-up

## TOC
- Open

## Open
**policy, real-brave, verify** — Verify the policy set against a real Brave once the store ID exists (forcelist install, Remove greyed out, DevTools blocked on the lock page, no private/guest windows). Needs an admin shell on a test PC.
**headed, verify** — On a headed test PC: "Leave site?" page during lock (cover stays, retry on activation), Save Page As / PDF viewer save / drag-out while downloads are blocked, Leo side panel while locked, two profiles with input only in one (focus-based lock).
**store-review, store** — Submitted for review 2026-12-19 (item `kegbnhlcelkeemomidchbhmkfbajmanp`, unlisted). Watch for Google's review mail; on a rejection, fix per its reason and resubmit with `store/dashboard.md`.
**store-id, setup** — After approval: put the store ID into README (NOTE "store ID is not in the repo yet"), `setup.example.json` and the playbook, so the on-site setup installs the store build.
**privacy-page, store** — `store/privacy.md` is mirrored word for word at https://www.spqrk.at/profile-lock/privacy (spqrk.at site repo). Any change here must also go there, and the dashboard disclosures must match.
**i18n, public** — Before going public: review the English copy and screenshots in English.
**brave-extras, verify** — On the test PC check brave://policy shows the 13 Brave extras as OK (no 'unknown policy'), and Leo/Wallet/Rewards/VPN/News icons are gone in every profile.
**setup-policy, verify (elevated)** — Run `npm test` once in an elevated shell: it then also tests the setup script's policy path (`?setup=` link with real managed storage, HKCU, cleaned up). Not yet run: this session was not elevated. On the practice PC, check `brave://policy` → "Profile Lock" section shows `profiles` without errors.
**setup-first-install, verify** — Practice PC, first `-Open` after `-Install` + one Brave start: confirm `-Open` reports profiles without the extension as "Not ready" (folder check `<profile>\Extensions\<id>`), and that `-Only` after a minute opens them on their setup. If the folder check proves unreliable (e.g. the store install lands elsewhere), check Preferences instead.
