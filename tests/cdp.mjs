// Minimal Chrome DevTools Protocol driver for Brave (no dependencies, Node 22+).
// Always runs a throwaway --user-data-dir, so the real browser profiles are never touched.
import { spawn } from 'node:child_process';

export const BRAVE = process.env.BRAVE_EXE || 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch({ userDataDir, port = 9333, args = [], headless = false }) {
  const proc = spawn(BRAVE, [
    `--user-data-dir=${userDataDir}`, `--remote-debugging-port=${port}`,
    '--no-first-run', '--no-default-browser-check', '--disable-features=BraveRewards',
    ...(headless ? ['--headless=new'] : []), ...args,
  ], { stdio: 'ignore' });
  let ver;
  for (let i = 0; i < 60 && !ver; i++) {
    await sleep(500);
    ver = await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json()).catch(() => null);
  }
  if (!ver) { proc.kill(); throw new Error('Brave did not expose CDP'); }
  // The port must belong to the browser we just started, not to one left over.
  if (proc.exitCode !== null) throw new Error(`Brave exited (${proc.exitCode}); port ${port} may be taken by another browser`);
  const ws = new WebSocket(ver.webSocketDebuggerUrl);
  const pending = new Map();
  const listeners = new Set();
  let seq = 0;
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id) { const p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } }
    else for (const fn of listeners) fn(m);
  };
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  // Never hang: pending calls fail when the browser goes away or does not answer.
  const failAll = (why) => { for (const p of pending.values()) p.rej(new Error(why)); pending.clear(); };
  ws.onclose = () => failAll('CDP socket closed');
  proc.on('exit', (code) => failAll(`Brave exited (${code})`));

  const b = {
    version: ver, proc,
    send(method, params = {}, sessionId) {
      const id = ++seq;
      ws.send(JSON.stringify({ id, method, params, sessionId }));
      return new Promise((res, rej) => {
        const timer = setTimeout(() => { pending.delete(id); rej(new Error(`CDP ${method} timed out`)); }, 30000);
        pending.set(id, { res: (v) => { clearTimeout(timer); res(v); }, rej: (e) => { clearTimeout(timer); rej(e); } });
      });
    },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    async targets() { return (await b.send('Target.getTargets')).targetInfos; },
    async pages() { return (await b.targets()).filter((t) => t.type === 'page'); },
    async urlOf(targetId) { return (await b.targets()).find((t) => t.targetId === targetId)?.url; },
    async open(url) { return (await b.send('Target.createTarget', { url })).targetId; },
    async attach(targetId) { return (await b.send('Target.attachToTarget', { targetId, flatten: true })).sessionId; },
    async detach(sessionId) { await b.send('Target.detachFromTarget', { sessionId }).catch(() => {}); },
    async eval(targetId, expression) {
      const s = await b.attach(targetId);
      try {
        const r = await b.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, s);
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
      } finally { await b.detach(s); }
    },
    async screenshot(targetId, { width, height, transparent = false, colorScheme } = {}) {
      const s = await b.attach(targetId);
      try {
        if (colorScheme) await b.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: colorScheme }] }, s);
        if (width) await b.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, s);
        if (transparent) await b.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } }, s);
        if (colorScheme || width) await sleep(300);
        const { data } = await b.send('Page.captureScreenshot', { format: 'png' }, s);
        return Buffer.from(data, 'base64');
      } finally { await b.detach(s); }
    },
    async close() {
      await b.send('Browser.close').catch(() => {});
      await new Promise((r) => { proc.on('exit', r); setTimeout(r, 8000); });
      try { proc.kill(); } catch {}
      ws.close();
    },
  };
  return b;
}
