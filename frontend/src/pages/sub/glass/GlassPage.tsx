import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { ClipboardManager, LanguageManager } from '@/utils';
import { daysUntil, resolveSubStatus, type SubStatus } from '../subPageModel';
import { sanitizeSupportUrl } from '../supportUrl';
import GlassGauge from './GlassGauge';
import GlassIcon, { type GlassIconName } from './GlassIcon';
import GlassTools from './GlassTools';
import { customerName, formatBytes, formatDay, localDigits } from './glassModel';
import './glass.css';

const THEME_KEY = 'sub-page-theme';
const RTL_LANGUAGES = new Set(['fa-IR', 'ar-EG']);
const STATUS_KEYS: Record<SubStatus, string> = {
  active: 'subscription.active',
  unlimited: 'subscription.active',
  expired: 'subscription.expired',
  depleted: 'subscription.depleted',
  disabled: 'subscription.inactive',
};

interface GlassPageProps {
  data: SubPageData;
  lang: string;
  now: number;
  onLangChange: (lang: string) => void;
}

function GlassLink({
  href,
  icon,
  className,
  children,
}: {
  href: string;
  icon: GlassIconName;
  className?: string;
  children: ReactNode;
}) {
  return (
    <a href={href} className={className} target="_blank" rel="noopener noreferrer">
      <GlassIcon name={icon} />
      <span>{children}</span>
    </a>
  );
}

function MetaRow({
  icon,
  label,
  value,
  online,
}: {
  icon: GlassIconName;
  label: string;
  value?: string;
  online?: boolean;
}) {
  return (
    <div className="row spread meta">
      <div className="row">
        <GlassIcon name={icon} />
        <span>{label}</span>
      </div>
      {value && <span className={online ? 'online' : 'sub'}>{value}</span>}
    </div>
  );
}

export default function GlassPage({ data, lang, now, onLangChange }: GlassPageProps) {
  const { t } = useTranslation();
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light',
  );
  const [toast, setToast] = useState('');
  const toastTimer = useRef(0);

  const say = useCallback((text: string) => {
    window.clearTimeout(toastTimer.current);
    setToast(text);
    toastTimer.current = window.setTimeout(() => setToast(''), 2500);
  }, []);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const copy = useCallback(
    async (value: string, done?: string) => {
      const ok = await ClipboardManager.copyText(value);
      say(ok ? (done ?? t('copied')) : t('subscription.copyFailed'));
    },
    [say, t],
  );

  const heading = data.subTitle || t('subscription.title');
  useEffect(() => {
    document.title = heading;
    document.documentElement.style.colorScheme = theme;
  }, [heading, theme]);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem(THEME_KEY, next);
    setTheme(next);
  };

  const down = Number(data.downloadByte || 0);
  const up = Number(data.uploadByte || 0);
  const used = Number(data.usedByte || 0) || down + up;
  const total = Number(data.totalByte || 0);
  const left = Math.max(0, total - used);
  const expireMs = Number(data.expire || 0) * 1000;
  const lastOnline = Number(data.lastOnline || 0);
  const jalali = data.datepicker === 'jalalian';
  const status = resolveSubStatus(
    { enabled: !!data.enabled, usedByte: used, totalByte: total, expireMs },
    now,
  );
  const stopped = status !== 'active' && status !== 'unlimited';
  const days = daysUntil(expireMs, now);
  const ending = !stopped && ((days !== null && days <= 3) || (total > 0 && used >= total * 0.9));

  const bytes = (n: number) => {
    const { value, unit } = formatBytes(n, lang);
    return `${value} ${unit}`;
  };
  const amount = formatBytes(left, lang);
  const clientNames = [
    ...new Set(
      [
        ...(data.emails ?? []),
        ...(data.ciscoLogins ?? []).map((l) => l.email ?? ''),
        ...(data.openvpnProfiles ?? []).map((p) => p.email ?? ''),
      ].filter(Boolean),
    ),
  ];
  const timeLeft =
    status === 'expired'
      ? t('subscription.timeUp')
      : days === null
        ? t('subscription.noExpiry')
        : t('subscription.daysLeftCount', { count: new Intl.NumberFormat(lang).format(days) });

  const support = sanitizeSupportUrl(data.subSupportUrl ?? '');
  // Someone who has run out needs a way to renew more than anything else here.
  const supportFirst = support !== '' && stopped;

  return (
    <div className="glass-page" data-theme={theme} dir={RTL_LANGUAGES.has(lang) ? 'rtl' : 'ltr'}>
      <div className="space" aria-hidden="true" />
      <main>
        <header>
          <h1 dir="auto">{localDigits(heading, lang)}</h1>
          <div className="row">
            <div className="lang">
              <span className="icon">
                <GlassIcon name="globe" />
              </span>
              <select
                aria-label={t('pages.settings.language')}
                value={lang}
                onChange={(e) => onLangChange(e.target.value)}
              >
                {LanguageManager.supportedLanguages.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="icon round"
              aria-label={t('menu.theme')}
              title={t('menu.theme')}
              onClick={toggleTheme}
            >
              <GlassIcon name={theme === 'dark' ? 'sun' : 'moon'} />
            </button>
          </div>
        </header>
        <div className="panels">
          <section className="glass">
            <div className="row spread">
              <bdi className="account">{clientNames.map(customerName).join(', ') || data.sId}</bdi>
              <span className={`chip${stopped ? ' stop' : ending ? ' warn' : ''}`}>
                {ending ? t('subscription.endingSoon') : t(STATUS_KEYS[status])}
              </span>
            </div>
            <GlassGauge
              caption={t('subscription.dataLeft')}
              value={total > 0 ? amount.value : t('subscription.unlimited')}
              unit={total > 0 ? amount.unit : ''}
              ratio={total > 0 ? left / total : 1}
              unlimited={total <= 0}
              stopped={stopped}
            />
            <div className="usage">
              <span className="sub">{t('subscription.used')}</span> <b>{bytes(used)}</b>
              {total > 0 && (
                <span className="sub"> {t('subscription.ofTotal', { total: bytes(total) })}</span>
              )}
            </div>
            <div className="pair">
              {(
                [
                  ['down', t('subscription.downloaded'), down],
                  ['up', t('subscription.uploaded'), up],
                ] as const
              ).map(([icon, label, value]) => (
                <div key={icon}>
                  <div className="row label">
                    <GlassIcon name={icon} />
                    <span>{label}</span>
                  </div>
                  <b>{bytes(value)}</b>
                </div>
              ))}
            </div>
            <MetaRow
              icon="clock"
              label={timeLeft}
              value={expireMs > 0 ? formatDay(expireMs, lang, jalali) : ''}
            />
            {data.isOnline ? (
              <MetaRow
                icon="wifi"
                label={t('subscription.connection')}
                value={t('online')}
                online
              />
            ) : (
              <MetaRow
                icon="wifi"
                label={t('lastOnline')}
                value={
                  lastOnline > 0
                    ? formatDay(lastOnline, lang, jalali, true)
                    : t('subscription.neverOnline')
                }
              />
            )}
            {supportFirst && (
              <div className="meta">
                <GlassLink href={support} icon="support" className="primary full">
                  {t('subscription.support')}
                </GlassLink>
              </div>
            )}
          </section>
          <GlassTools
            data={data}
            lang={lang}
            stopped={stopped}
            clientNames={clientNames}
            onCopy={copy}
            onSay={say}
          />
        </div>
        {support && !supportFirst && (
          <footer>
            <GlassLink href={support} icon="support">
              {t('subscription.support')}
            </GlassLink>
          </footer>
        )}
      </main>
      <div className="toast" role="status">
        {toast}
      </div>
    </div>
  );
}
