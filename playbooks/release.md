Use when shipping a new version of Profile Lock to the Chrome Web Store.

# Release
1. Bump `version` in `extension/manifest.json` and `package.json` (same value).
2. `npm test` (must be all PASS) and `npm run test:policy`.
3. If `icons/icon.svg` changed: `npm run icons`.
4. `npm run pack` → `dist/profile-lock-<version>.zip`.
5. Store screenshots (1280×800), only if the UI changed: `node scripts/store-shots.mjs de` and `node scripts/store-shots.mjs en` → `store/assets/de/` and `store/assets/en/` (the same five per language, see `store/dashboard.md`). Look at all ten before uploading. Promo tiles: `node scripts/store-art.mjs`.
6. Developer Dashboard (owner logs in; Chrome blocks extension automation there): by hand with `store/dashboard.md`, or hand `playbooks/release-computer-use.md` to an agent with computer use (Codex).
7. After approval: Chrome and Brave update installed copies on their own (hours). Check one PC: `chrome://extensions` or `brave://extensions` version.
8. `git tag v<version>`; push only with the owner's go. Then a GitHub release with the store zip and a short changelog (the README's Release badge reads GitHub releases): `gh release create v<version> dist/profile-lock-<version>.zip --title v<version> --notes "…"`.
