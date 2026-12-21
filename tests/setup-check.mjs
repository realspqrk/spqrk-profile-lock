// Helper for setup.tests.ps1: checks the policy JSON the setup script wrote the way the
// extension will (lib/setup.js), and that each PIN record verifies with the PIN it came from.
//   node tests/setup-check.mjs <policy.json> <name>=<pin>[,<pin>] ...
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const { checkSetup } = await import('../extension/lib/setup.js');
const { checkPin } = await import('../extension/lib/pin.js');
const all = JSON.parse(readFileSync(process.argv[2], 'utf8').replace(/^\uFEFF/, ''));
const out = {};
for (const [name, spec] of Object.entries(all)) {
  const c = checkSetup(spec);
  out[name] = { ok: c.ok, field: c.field, profilePin: null, adminPin: null, allowList: c.setup?.allowList, block: c.setup?.blockDownloads, idleMin: c.setup?.idleMin };
  for (const k of ['profilePin', 'adminPin']) if (c.ok && c.setup[k]?.record) out[name][k] = c.setup[k].record;
}
for (const arg of process.argv.slice(3)) {
  const [name, pins] = arg.split('=');
  const [p, a] = pins.split(',');
  const o = out[name];
  if (o) { o.profilePinOk = p ? await checkPin(o.profilePin, p) : o.profilePin === null; o.adminPinOk = a ? await checkPin(o.adminPin, a) : o.adminPin === null; }
}
for (const o of Object.values(out)) { delete o.profilePin; delete o.adminPin; }
console.log(JSON.stringify(out));
