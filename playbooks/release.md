Use when shipping a new version of Profile Lock to the Chrome Web Store.

# Release
1. Bump `version` in `extension/manifest.json` and `package.json` (same value).
2. `npm test` (must be all PASS) and `npm run test:policy`.
3. If `icons/icon.svg` changed: `npm run icons`.
4. `npm run pack` → `dist/profile-lock-<version>.zip`.
5. Store screenshots (1280×800): `tests/e2e.mjs` writes them to `<scratch>/shots` (`lock-*`, `settings-*`).
6. Developer Dashboard (owner logs in; Chrome blocks extension automation there) → item → Package → Upload new package → Submit. Listing texts: `store/`.
7. After approval: Brave updates force-installed copies on its own (hours). Check one PC: `brave://extensions` version.
8. `git tag v<version>`; push only with the owner's go.
