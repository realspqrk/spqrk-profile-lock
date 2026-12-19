# Chrome Web Store – privacy practices tab (copy into the dashboard)

**Single purpose:** Protect a browser profile on a shared computer with a PIN lock and an optional download block.

| Permission | Justification |
|---|---|
| tabs | Read each tab's address to cover it with the lock page while the profile is locked, and send it back to that address after unlocking. Also catches internal pages (settings, history) that are not network requests. |
| declarativeNetRequest + host permission `<all_urls>` | While locked, redirect every top-level page load to the extension's lock page before the page loads, so no content is shown. The redirect requires host access to all sites. No request content is read or modified otherwise. |
| scripting | When the profile locks, place a cover over tabs that are already open so their content disappears at once (the redirect only acts on the next page load), and remove it after unlocking. |
| storage | Keep the PIN hashes and settings locally; keep the unlocked state for the browser session only. Read setup templates an administrator placed in managed storage (policy). |
| idle | Lock the profile after the chosen inactivity time and when Windows locks the screen. |
| downloads | Cancel downloads while the download block is on, unless the user opened a time window with the PIN or the site is on the allow list. |
| notifications | Tell the user that a download was blocked or that the download window ended. |
| alarms | Update the remaining-minutes badge and end the download window on time. |

**Remote code:** No. All code ships in the package.
**Data usage:** Collects nothing. Certify: no sale, no use unrelated to the single purpose, no creditworthiness use.
**Privacy policy URL:** host `store/privacy.md` (e.g. spqrk.at/profile-lock/privacy or the public GitHub repo).
