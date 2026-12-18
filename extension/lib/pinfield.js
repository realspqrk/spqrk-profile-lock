// Shared PIN form behaviour: format check before sending, busy state, wait countdown,
// error linked to the field, focus back on the field.
import { t } from './i18n.js';

const PIN_OK = /^\d{4,12}$/;

/**
 * @param {{form: HTMLFormElement, input: HTMLInputElement, msg: HTMLElement, submit: (pin: string) => Promise<any>,
 *          onOk?: (r: any) => void, errorText?: (r: any) => string}} o
 */
export function pinForm(o) {
  const button = o.form.querySelector('[type=submit]');
  o.input.setAttribute('aria-describedby', o.msg.id);
  let timer = 0;
  o.msg.setAttribute('aria-live', 'polite');
  const show = (text, kind = 'error') => {
    o.msg.textContent = text;
    o.msg.classList.toggle('is-wait', kind === 'wait');
    o.msg.classList.toggle('is-ok', kind === 'ok');
    o.input.setAttribute('aria-invalid', String(kind === 'error' && !!text));
  };
  /** Countdown from an end time (survives throttled timers); announced at start and end only. */
  const wait = (secs) => {
    clearInterval(timer);
    const end = Date.now() + secs * 1000;
    button.disabled = true;
    // Announced once; the ticking seconds are visual only (aria-hidden), so screen readers
    // hear the start and the end, not every second.
    show(t('waitTooMany') + ' ', 'wait');
    const sec = document.createElement('span');
    sec.setAttribute('aria-hidden', 'true');
    sec.textContent = t('waitIn', [String(secs)]);
    o.msg.append(sec);
    timer = setInterval(() => {
      const left = Math.ceil((end - Date.now()) / 1000);
      if (left > 0) { sec.textContent = t('waitIn', [String(left)]); return; }
      clearInterval(timer);
      button.disabled = false;
      show(t('retryNow'), 'ok');
      o.input.focus();
    }, 500);
  };
  o.form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (button.disabled) return;
    const pin = o.input.value;
    if (!PIN_OK.test(pin)) { show(t('errPinShort')); o.input.focus(); return; }
    show('');
    button.disabled = true;
    o.input.value = '';
    let r;
    try { r = await o.submit(pin); } catch { r = { ok: false, error: 'disconnected' }; } finally { button.disabled = false; }
    if (r?.ok) { show(''); o.onOk?.(r); return; }
    if (r?.wait) return wait(r.wait);
    show(r?.error === 'disconnected' ? t('errDisconnected') : o.errorText?.(r) || t('wrongPin'));
    o.input.focus();
  });
  /** Drops any running wait (e.g. the PIN kind changed) and clears field and message. */
  const reset = () => { clearInterval(timer); button.disabled = false; o.input.value = ''; show(''); };
  return { show, wait, reset };
}
