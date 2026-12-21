Use when an agent with computer use (Codex) uploads a prepared Profile Lock release to the Chrome Web Store dashboard. The repo side (tests, zip, assets, texts) is done first by `playbooks/release.md` steps 1–5.

# Release via computer use (Chrome Web Store dashboard)

Why computer use: Chrome blocks every extension on the dashboard, so Claude in Chrome and scripted browsers cannot fill it (known.md **webstore, automation**). OS-level screen control works.

## Inputs (check before touching the dashboard)
- [ ] `dist/profile-lock-<version>.zip` exists and `<version>` equals `extension/manifest.json` → `version`.
- [ ] `store/listing-en.md`, `store/listing-de.md`: descriptions to paste (block under `Description:` up to, not including, `Category suggestion`).
- [ ] `store/assets/en/screenshot-1…5-1280x800.png`, `store/assets/de/screenshot-1…5-1280x800.png`, `store/assets/promo-small-440x280.png`, `store/assets/promo-marquee-1400x560.png`.
- [ ] `store/dashboard.md`: the fill sheet; every field and its value.
- [ ] The GitHub repo is public if the descriptions link it (open `https://github.com/realspqrk/spqrk-profile-lock` logged out, or ask the owner). If it is not, stop and ask.
- [ ] The owner's handoff names: visibility (keep **Unlisted** unless the owner wrote **Public**) and whether to publish automatically after review (default: yes). The current release's handoff is the section **Release <version>** below; for the next release, add a new one in the same shape (what changes, field by field) and remove the old one.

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

## Release 1.1.0: the update on the live item (owner handoff, 2026-12-21)
Live now: 1.0.0, unlisted, approved 2026-12-19. This is an **update**, not a new item: the item ID stays, users get it automatically after approval.

**Owner decisions for this run** (change only if the owner says otherwise):
- Visibility: **stays Unlisted**. Publish automatically after review: **yes**.
- The GitHub repo is public (the descriptions link it). Check: open https://github.com/realspqrk/spqrk-profile-lock in a private window; it must show the code, not 404. If it shows 404: stop.

**What changes against 1.0.0, field by field** (everything else stays as it is: do not retype it):

| # | Tab / field | Action for 1.1.0 | Source |
|---|---|---|---|
| 1 | Package | Upload new package; the page must then show **1.1.0** | `dist/profile-lock-1.1.0.zip` |
| 2 | Package → permissions shown | Must be the same list as 1.0.0 (no new permission in 1.1.0). A new permission or host warning: stop | — |
| 3 | Store listing (en) → Description | Replace whole text (new persona, idle 1 min–8 h or Never, platforms, open source) | `store/listing-en.md`, block under `Description:` up to, not including, `Category suggestion` |
| 4 | Store listing (en) → Global screenshots | Delete all 5 (they are the German ones from 1.0.0), upload the English 1–5 in order | `store/assets/en/screenshot-1…5-1280x800.png` |
| 5 | Store listing (en) → Small promo tile | Replace (new text "on shared computers") | `store/assets/promo-small-440x280.png` |
| 6 | Store listing (en) → Marquee | Replace (new tagline) | `store/assets/promo-marquee-1400x560.png` |
| 7 | Store listing (de) → Description | Replace whole text | `store/listing-de.md`, same block |
| 8 | Store listing (de) → Localized screenshots | Replace all with the German 1–5 in order (v1.1.0 footer, new idle text) | `store/assets/de/screenshot-1…5-1280x800.png` |
| 9 | Privacy → Justification **idle** | Replace with the `idle` row text | `store/permissions.md` |
| 10 | Privacy → Justification **alarms** | Replace with the `alarms` row text (now also idle times over 4 h) | `store/permissions.md` |
| 11 | Privacy → everything else | Compare only; must match `store/dashboard.md` → Privacy. Do not change | — |
| 12 | Test instructions (reviewer) | Replace with the block in `store/dashboard.md` → Test instructions (step 5 now names the idle choices) | `store/dashboard.md` |
| 13 | Distribution | Compare only: Unlisted, all regions, free | — |

Title and summary come from the package (en: "Protects a browser profile with a PIN and blocks downloads on shared computers. Locks on restart, when idle and on screen lock."; de: "PIN-Sperre für Browser-Profile und Download-Sperre an geteilten Computern. Sperrt bei Neustart, Inaktivität und Bildschirmsperre."). After step 1 the listing shows these; nothing to type. If it still shows the 1.0.0 summary ("…shared PCs… when Windows locks"), the upload did not take: stop.

**Order:** rows 1–2 (Steps 1–2 above), then 3–6 (Step 3), 7–8 (Step 4), 9–12 (Step 5), 13 (Step 6), then Steps 7–9. Save draft after each tab.

**Extra checks for Step 7 in this release:**
- EN screenshot 2 shows the idle card with "“Never” turns off only this timer"; DE screenshot 2 shows "„Nie“ schaltet nur diese Zeit ab".
- EN screenshot 4 bottom shows "About Profile Lock & legal · v1.1.0".
- Description (en) contains "1, 2, 5, 10, 15 or 30 min, 1, 2, 4 or 8 h, or never" and the GitHub link.

**Report line 1 for this run:** `RELEASE submitted 1.1.0` or `RELEASE stopped at step <n>: <reason>`. Then the owner (or the next agent) does `playbooks/release.md` step 8 after approval: tag `v1.1.0` and a GitHub release with the zip.

## Report back
- Line 1: `RELEASE submitted <version>` or `RELEASE stopped at step <n>: <reason>`.
- One line per step: done or skipped, plus what changed.
- Paths of the screenshots from steps 7 and 9.
- After it is submitted, the repo side continues with `playbooks/release.md` steps 7–8 (tag, GitHub release); the owner gives the go to push.
