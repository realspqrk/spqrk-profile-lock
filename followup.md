# Follow-up

## TOC
- Open

## Open
**policy, real-brave, verify** — Verify the policy set against a real Brave with the store ID `kegbnhlcelkeemomidchbhmkfbajmanp` (forcelist install, Remove greyed out, DevTools blocked on the lock page, no private/guest windows). Needs an admin shell on a test PC.
**headed, verify** — On a headed test PC: "Leave site?" page during lock (cover stays, retry on activation), Save Page As / PDF viewer save / drag-out while downloads are blocked, Leo side panel while locked, two profiles with input only in one (focus-based lock).
**privacy-page, store** — `store/privacy.md` is mirrored word for word at https://www.spqrk.at/profile-lock/privacy (spqrk.at site repo). Any change here must also go there, and the dashboard disclosures must match.
**product-page, site** — https://www.spqrk.at/profile-lock (spqrk.at site repo) still says Windows-only, idle 1–60 min, has no store link: update it from `store/listing-*.md` (persona, idle 1 min–8 h or never, Chrome/Brave on Windows/macOS/Linux, store URL https://chromewebstore.google.com/detail/kegbnhlcelkeemomidchbhmkfbajmanp, GitHub link).
**store-upload, store** — v1.1.0 upload: also replace the screenshots (`store/assets/en` global, `store/assets/de` localized) and promo tiles; paste the new descriptions from `store/listing-*.md` (`playbooks/release-computer-use.md`).
**brave-extras, verify** — On the test PC check brave://policy shows the 13 Brave extras as OK (no 'unknown policy'), and Leo/Wallet/Rewards/VPN/News icons are gone in every profile.
**setup-policy, verify (elevated)** — Run `npm test` once in an elevated shell: it then also tests the setup script's policy path (`?setup=` link with real managed storage, HKCU, cleaned up). Not yet run: this session was not elevated. On the practice PC, check `brave://policy` → "Profile Lock" section shows `profiles` without errors.
**setup-first-install, verify** — Practice PC, first `-Open` after `-Install` + one Brave start: confirm `-Open` reports profiles without the extension as "Not ready" (folder check `<profile>\Extensions\<id>`), and that `-Only` after a minute opens them on their setup. If the folder check proves unreliable (e.g. the store install lands elsewhere), check Preferences instead.
