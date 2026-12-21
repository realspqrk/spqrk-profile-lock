// Fills data-i18n / data-i18n-placeholder / data-i18n-title / data-i18n-aria from _locales.
export const t = (key, subs) => chrome.i18n.getMessage(key, subs) || key;
// The language of the texts actually shown: the browser's language if there are texts for it
// (de, en), otherwise the English fallback (a French browser gets English, marked as English).
export const uiLang = () => chrome.i18n.getMessage('langCode') || 'en';
export function localize(root = document) {
  document.documentElement.lang = uiLang();
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder);
  for (const el of root.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
  for (const el of root.querySelectorAll('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria));
}
export const send = (msg) => chrome.runtime.sendMessage(msg);
export function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString(uiLang(), { hour: 'numeric', minute: '2-digit' });
}
