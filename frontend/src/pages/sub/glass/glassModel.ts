import { buildSubApps, type AppPlatform } from '../subPageModel';

export type GlassPlatform = AppPlatform | 'windows';

export interface GlassApp {
  id: string;
  platform: GlassPlatform;
  name: string;
  // Opens the app with the subscription filled in; '' when the app has no such link.
  open: string;
  download: string;
}

const PLAY = 'https://play.google.com/store/apps/details?id=';
const APP_STORE = 'https://apps.apple.com/app/id';
const latest = (repo: string) => `https://github.com/${repo}/releases/latest`;

const DOWNLOADS: Record<string, string> = {
  'android-v2rayng': latest('2dust/v2rayNG'),
  'android-happ': latest('Happ-proxy/happ-android'),
  'android-v2box': `${PLAY}dev.hexasoftware.v2box`,
  'android-sing-box': `${PLAY}io.nekohasekai.sfa`,
  'android-v2raytun': `${PLAY}com.v2raytun.android`,
  'android-incy': `${PLAY}llc.itdev.incy`,
  'ios-streisand': `${APP_STORE}6450534064`,
  'ios-v2box': `${APP_STORE}6446814690`,
  'ios-shadowrocket': `${APP_STORE}932747118`,
  'ios-happ': `${APP_STORE}6504287215`,
  'ios-incy': `${APP_STORE}6756943388`,
  'windows-happ': latest('Happ-proxy/happ-desktop'),
  'windows-hiddify': latest('hiddify/hiddify-app'),
  'windows-v2rayn': latest('2dust/v2rayN'),
};

const ORDER = ['v2rayng', 'streisand', 'happ', 'v2box'];

const rank = (id: string) => {
  const at = ORDER.indexOf(id.slice(id.indexOf('-') + 1));
  return at < 0 ? ORDER.length : at;
};

export function allGlassApps(source: {
  subUrl: string;
  sId: string;
  subTitle: string;
}): GlassApp[] {
  const { android, ios } = buildSubApps(source);
  const windows = [
    { name: 'Happ', url: `happ://add/${source.subUrl}` },
    { name: 'Hiddify', url: `hiddify://import/${source.subUrl}` },
    { name: 'v2rayN', url: '' },
  ];
  return (Object.entries({ android, ios, windows }) as [GlassPlatform, typeof windows][]).flatMap(
    ([platform, apps]) =>
      apps
        .map((app) => {
          const id = `${platform}-${app.name.toLowerCase()}`;
          return { id, platform, name: app.name, open: app.url, download: DOWNLOADS[id] ?? '' };
        })
        .sort((a, b) => rank(a.id) - rank(b.id)),
  );
}

export function detectGlassPlatform(userAgent: string, touchPoints: number): GlassPlatform {
  if (/windows/i.test(userAgent)) return 'windows';
  if (/iphone|ipad|ipod/i.test(userAgent)) return 'ios';
  // iPadOS sends a Macintosh UA; only the touch screen tells it from a Mac.
  if (/macintosh/i.test(userAgent) && touchPoints > 1) return 'ios';
  return 'android';
}

const UNITS = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte', 'petabyte'];

export function formatBytes(bytes: number, lang: string): { value: string; unit: string } {
  let amount = Math.max(0, bytes);
  let i = amount === 0 ? 3 : 0;
  while (amount >= 1024 && i < UNITS.length - 1) {
    amount /= 1024;
    i++;
  }
  const parts = new Intl.NumberFormat(lang, {
    style: 'unit',
    unit: UNITS[i],
    unitDisplay: lang === 'fa-IR' ? 'long' : 'short',
    maximumFractionDigits: amount < 10 ? 2 : 1,
  }).formatToParts(amount);
  const join = (unit: boolean) =>
    parts
      .filter((p) => p.type !== 'literal' && (p.type === 'unit') === unit)
      .map((p) => p.value)
      .join('');
  return { value: join(false), unit: join(true) };
}

export function formatDay(ms: number, lang: string, jalali: boolean, withTime = false): string {
  // Persian readers get the Jalali calendar whatever the panel's own calendar is.
  const locale = jalali || lang === 'fa-IR' ? `${lang}-u-ca-persian` : lang;
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : {}),
  }).format(ms);
}

// "آلمان 1" reads in Persian digits, but a name with Latin letters (V2Ray, user_2026)
// is an identifier the customer may have to type, so it stays as it is.
export function localDigits(text: string, lang: string): string {
  if (lang !== 'fa-IR' || /[a-z]/i.test(text)) return text;
  return text.replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
}

// A reseller's clients are stored as "a12:ali"; the prefix is the panel's bookkeeping.
export const customerName = (email: string) => email.replace(/^a\d+:/, '');
