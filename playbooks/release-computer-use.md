Use when an agent with computer use (Codex) uploads a prepared Profile Lock release to the Chrome Web Store dashboard. The repo side (tests, zip, assets, texts) is done first by `playbooks/release.md` steps 1–5.

# Release via computer use (Chrome Web Store dashboard)

Why computer use: Chrome blocks every extension on the dashboard, so Claude in Chrome and scripted browsers cannot fill it (known.md **webstore, automation**). OS-level screen control works.

## Inputs (check before touching the dashboard)
- [ ] `dist/profile-lock-<version>.zip` exists and `<version>` equals `extension/manifest.json` → `version`.
- [ ] `store/listing-en.md`, `store/listing-de.md`: descriptions to paste (block under `Description:` up to, not including, `Category suggestion`).
- [ ] `store/assets/en/screenshot-1…5-1280x800.png`, `store/assets/de/screenshot-1…5-1280x800.png`, `store/assets/promo-small-440x280.png`, `store/assets/promo-marquee-1400x560.png`.
- [ ] `store/dashboard.md`: the fill sheet; every field and its value.
- [ ] The GitHub repo is public if the descriptions link it (open `https://github.com/realspqrk/spqrk-profile-lock` logged out, or ask the owner). If it is not, stop and ask.
- [ ] The owner's handoff names: visibility (keep **Unlisted** unless the owner wrote **Public**) and whether to publish automatically after review (default: yes).

## Rules
- The owner logs in. At any login, 2-step verification, payment or account screen: stop and ask the owner. Never type credentials.
- Change only what this playbook lists. Never touch: Account, trader/DSA details, Payments, Group publishers, "Unpublish", "Remove item", Privacy-tab answers except where step 5 says so.
- Item ID is `kegbnhlcelkeemomidchbhmkfbajmanp`. If the dashboard shows another item, stop.
- Labels may differ slightly from those below; match by meaning. If a field or button this playbook needs is missing, or an error appears, stop and report with a screenshot. Do not improvise.
- Do not submit if any check in step 7 fails.

## Steps
1. Open `https://chrome.google.com/webstore/devconsole` in the owner's logged-in Chrome. Select **Profile Lock** (item ID above). Note the current version and status shown.
2. **Package** (left menu) → **Upload new package** → choose `dist/profile-lock-<version>.zip`. Wait for the upload to finish. The page must now show `<version>`. An error (e.g. "version must be higher", manifest error): stop and report it verbatim.
3. **Store listing**, language **English (en)** (the "current editing language" picker at the top):
   - Description: select all, replace with the English description block.
   - Global screenshots: delete the existing ones, upload `store/assets/en/screenshot-1…5` in order 1–5.
   - Small promo tile and marquee: replace with the two promo PNGs.
   - Homepage URL `https://www.spqrk.at/profile-lock`, Support URL `https://www.spqrk.at/profile-lock#support` (keep if already set).
   - **Save draft**.
4. Same tab, switch the editing language to **Deutsch (de)**:
   - Description: replace with the German block from `store/listing-de.md`.
   - Localized screenshots: delete the existing ones, upload `store/assets/de/screenshot-1…5` in order.
   - **Save draft**.
5. **Privacy**: compare with `store/dashboard.md` → Privacy. Change only a field that differs from the sheet; permission justifications come from `store/permissions.md` (the `alarms` text changed in 1.1.0). **Save draft**.
6. **Distribution**: Visibility as the owner's handoff says (default Unlisted), all regions, free. **Save draft**.
7. Checks before submitting (screenshot each):
   - Package shows `<version>`.
   - EN and DE listing each show 5 screenshots, in order, the right language (EN: "Profile “Katharina” is locked"; DE: "Profil „Katharina“ ist gesperrt").
   - No red error or "required" marker on any tab.
8. **Submit for review**. In the dialog, "publish automatically after review" as the owner's handoff says (default on). Confirm.
9. The status must read **Pending review** (or the localized equivalent). Screenshot it.

## Report back
- Line 1: `RELEASE submitted <version>` or `RELEASE stopped at step <n>: <reason>`.
- One line per step: done or skipped, plus what changed.
- Paths of the screenshots from steps 7 and 9.
- After it is submitted, the repo side continues with `playbooks/release.md` steps 7–8 (tag, GitHub release); the owner gives the go to push.
