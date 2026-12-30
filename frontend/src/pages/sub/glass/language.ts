import { CookieManager, LanguageManager } from '@/utils';

const CHOSEN_KEY = 'sub-page-language';

export function chooseLanguage(lang: string): void {
  localStorage.setItem(CHOSEN_KEY, lang);
  LanguageManager.setLanguage(lang, 'subscription');
}

// Phones in Iran are often set to English, so there the clock's zone decides. The
// cookie cannot tell a choice from an earlier guess; only the stored choice wins.
export function settleLanguage(): void {
  if (localStorage.getItem(CHOSEN_KEY)) return;
  if (Intl.DateTimeFormat().resolvedOptions().timeZone === 'Asia/Tehran') {
    CookieManager.setCookie('subLang', 'fa-IR', 365);
  }
}
