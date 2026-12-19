// Renders the Chrome Web Store tiles and copies the screenshots into store/assets/.
// node scripts/store-art.mjs [shotsDir]   (shotsDir: a tests/e2e.mjs run's shots folder)
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BRAVE } from '../tests/cdp.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'store', 'assets');
const src = pathToFileURL(join(out, 'src', 'tiles.html')).href;
mkdirSync(out, { recursive: true });

function render(variant, w, h, file) {
  execFileSync(BRAVE, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
    `--window-size=${w},${h}`, `--screenshot=${join(out, file)}`, `${src}#${variant}`], { stdio: 'ignore' });
  console.log(file);
}
const shots = process.argv[2];
if (shots && existsSync(join(shots, 'store-popup-light.png'))) copyFileSync(join(shots, 'store-popup-light.png'), join(out, 'src', 'popup.png'));
render('promo', 440, 280, 'promo-small-440x280.png');
render('marquee', 1400, 560, 'promo-marquee-1400x560.png');
render('popup', 1280, 800, 'screenshot-3-1280x800.png');

if (shots) {
  for (const [from, to] of [['lock-light.png', 'screenshot-1-1280x800.png'], ['settings-configured-light.png', 'screenshot-2-1280x800.png'],
    ['store-allowlist-light.png', 'screenshot-4-1280x800.png'], ['lock-dark.png', 'screenshot-5-1280x800.png']]) {
    if (existsSync(join(shots, from))) { copyFileSync(join(shots, from), join(out, to)); console.log(to); }
  }
}
