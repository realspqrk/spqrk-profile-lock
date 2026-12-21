# Chrome Web Store dashboard: fill sheet

Item `kegbnhlcelkeemomidchbhmkfbajmanp` (approved and live: https://chromewebstore.google.com/detail/kegbnhlcelkeemomidchbhmkfbajmanp). One block per dashboard tab, in its order.
Claude in Chrome cannot open the dashboard (Chrome blocks all extensions there), so fill it by hand:
copy the texts, drag the files from `store/assets/`.

## Store listing

**English – en (default)**

| Field | Value |
|---|---|
| Title / Summary | from the package (nothing to do) |
| Description | the block under `Description:` in `store/listing-en.md`, up to (not including) `Category suggestion`. It links the GitHub repo: paste it only once the repo is public |
| Category | **Privacy & Security** (group "Make Chrome Yours") |
| Language | English (the package also brings German) |

**Deutsch – de**: change "Current editing language" to German, then paste the description from
`store/listing-de.md` the same way. Title and summary come from the package's German texts.

**Graphic assets** (all 24-bit PNG, no alpha; checked)

| Field | File |
|---|---|
| Store icon 128×128 | `store/assets/store-icon-128.png` (96 px artwork with 16 px transparent padding, per Google's icon guideline) |
| Global screenshots (English, default) | `store/assets/en/screenshot-1…5-1280x800.png` (English UI): 1 lock screen, 2 settings, 3 toolbar popup, 4 download allow list, 5 lock screen in dark mode |
| Localized screenshots (de) | `store/assets/de/screenshot-1…5-1280x800.png`: the same five with the German UI |
| Small promo tile 440×280 | `store/assets/promo-small-440x280.png` |
| Marquee 1400×560 (optional) | `store/assets/promo-marquee-1400x560.png` |
| Promo videos | leave empty |

**Additional fields**

| Field | Value |
|---|---|
| Official URL | leave empty (it needs Search Console verification of spqrk.at; only adds a "verified" line) |
| Homepage URL (optional) | `https://www.spqrk.at/profile-lock` (live since 2026-12-19) |
| Support URL (optional) | `https://www.spqrk.at/profile-lock#support` (live) |
| Mature content | No |

## Privacy

| Field | Value |
|---|---|
| Single purpose | Protect a browser profile on a shared computer with a PIN lock and an optional download block. |
| Permission justifications | one per permission, from `store/permissions.md` (tabs, declarativeNetRequest, host permission, scripting, storage, idle, downloads, notifications, alarms) |
| Remote code | **No, I am not using remote code** |
| Data usage, what is handled | tick **Web history** (tab addresses and download sources, read on the device only) and **Authentication information** (the PIN, stored as a salted hash). Leave all others unticked. |
| Certifications | tick all three: not sold to third parties; not used for unrelated purposes; not used for creditworthiness or lending |
| Privacy policy URL | `https://www.spqrk.at/profile-lock/privacy` (live; matches `store/privacy.md` word for word. If that file changes, the page must change too) |

Why tick anything when nothing leaves the device: Google's user-data FAQ says handling must be
disclosed "even when data is processed or stored locally". Ticking the two honest boxes matches the
privacy policy; leaving them empty while the policy describes reading tab addresses invites a
rejection.

## Distribution

| Field | Value |
|---|---|
| Visibility | **Unlisted** |
| Regions | All regions |
| Payment | Free |

## Test instructions (for the reviewer)

```
No account or login needed. Profile Lock is off until set up.
1. Open the extension's options page (Details > Extension options).
2. Profile PIN: enter 1234. Turn on "Lock this profile with a PIN". Save.
3. Press Alt+Shift+L (or the toolbar popup > "Lock profile now"): every tab shows the lock page; enter 1234 to unlock.
4. Turn on "Block downloads" and "Allow temporary downloads", Save. Any download is now cancelled with a notification.
   In the toolbar popup, enter 1234 to allow downloads for 10 minutes.
5. Optional: "Lock when the profile is not in use" offers 1 min to 8 h or Never; the admin-PIN field protects the settings; the allow list lets downloads from listed sites through.
All data stays in chrome.storage on the device; nothing is sent anywhere.
```

## Account (check once)

Trader declaration (EU DSA) is done at account level: address and a verified phone number appear
publicly at the bottom of the listing. Changing them later restarts the verification.
