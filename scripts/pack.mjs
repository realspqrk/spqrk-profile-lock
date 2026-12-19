// Builds the Chrome Web Store upload: dist/profile-lock-<version>.zip (manifest at the zip root).
// Usage: node scripts/pack.mjs
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(join(root, 'extension/manifest.json'), 'utf8'));
const out = join(root, 'dist', `profile-lock-${version}.zip`);
mkdirSync(join(root, 'dist'), { recursive: true });
rmSync(out, { force: true });
// Everything in extension/ except the icon source, plus the LICENSE (MIT asks for it in copies). Windows' own bsdtar writes zip with -a
// (Git Bash's GNU tar comes first on PATH and reads "D:" as a remote host).
const tar = process.platform === 'win32' ? join(process.env.SystemRoot || 'C:/Windows', 'System32', 'tar.exe') : 'bsdtar';
execFileSync(tar, ['-a', '-c', '-f', out, '--exclude=icons/icon.svg', '-C', join(root, 'extension'), ...readdirSync(join(root, 'extension')), '-C', root, 'LICENSE'], { stdio: 'inherit' });
console.log(out);
