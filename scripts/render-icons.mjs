// Renders extension/icons/icon.svg to the PNG sizes the manifest needs (Brave over CDP).
// Usage: node scripts/render-icons.mjs
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from '../tests/cdp.mjs';

const icons = resolve(dirname(fileURLToPath(import.meta.url)), '../extension/icons');
const svg = readFileSync(join(icons, 'icon.svg'), 'utf8');
const tmp = mkdtempSync(join(tmpdir(), 'pl-icons-'));
const b = await launch({ userDataDir: join(tmp, 'udd'), port: 9334, headless: true });
try {
  for (const size of [16, 32, 48, 128]) {
    const html = join(tmp, `i${size}.html`);
    writeFileSync(html, `<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" style="display:block" `)}</body></html>`);
    const id = await b.open('file:///' + html.replace(/\\/g, '/'));
    await sleep(400);
    writeFileSync(join(icons, `icon-${size}.png`), await b.screenshot(id, { width: size, height: size, transparent: true }));
    console.log('icon', size);
  }
} finally {
  await b.close();
  rmSync(tmp, { recursive: true, force: true });
}
