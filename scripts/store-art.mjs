// Renders the Chrome Web Store promo tiles into store/assets/ (language-neutral, English copy).
// node scripts/store-art.mjs
// Screenshots per language: node scripts/store-shots.mjs <de|en>
import { execFileSync } from 'node:child_process';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BRAVE } from '../tests/cdp.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'store', 'assets');
const src = pathToFileURL(join(out, 'src', 'tiles.html')).href;

function render(variant, w, h, file) {
  execFileSync(BRAVE, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
    `--window-size=${w},${h}`, `--screenshot=${join(out, file)}`, `${src}#${variant}`], { stdio: 'ignore' });
  console.log(file);
}
render('promo', 440, 280, 'promo-small-440x280.png');
render('marquee', 1400, 560, 'promo-marquee-1400x560.png');
