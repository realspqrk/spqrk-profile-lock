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
  const show = (text, kind = 'error') => {
    o.msg.textContent = text;
    o.msg.classList.toggle('is-wait', kind === 'wait');
    o.msg.classList.toggle('is-ok', kind === 'ok');
    o.input.setAttribute('aria-invalid', String(kind === 'error' && !!text));
  };
  const wait = (secs) => {
    clearInterval(timer);
    let left = secs;
    button.disabled = true;
    show(t('waitSecs', [String(left)]), 'wait');
    timer = setInterval(() => {
      left -= 1;
      if (left > 0) { o.msg.textContent = t('waitSecs', [String(left)]); return; }
      clearInterval(timer);
      button.disabled = false;
      show(t('retryNow'), 'ok');
      o.input.focus();
    }, 1000);
  };
  o.form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (button.disabled) return;
    const pin = o.input.value;
    if (!PIN_OK.test(pin)) { show(t('errPinShort')); o.input.focus(); return; }
    button.disabled = true;
    o.input.value = '';
    let r;
    try { r = await o.submit(pin); } finally { button.disabled = false; }
    if (r?.ok) { show(''); o.onOk?.(r); return; }
    if (r?.wait) return wait(r.wait);
    show(o.errorText?.(r) || t('wrongPin'));
    o.input.focus();
  });
  return { show, wait };
}
