import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { QRCode } from 'antd';

import { FileManager } from '@/utils';
import { clientNameInRemark, wireguardFileNames } from '@/lib/inbounds/label';
import {
  amneziawgConfigFromLink,
  isPostQuantumLink,
  wireguardConfigFromLink,
} from '@/lib/xray/inbound-link';
import { parseLinkParts } from '@/lib/xray/link-label';
import { fitsInQrCode } from '@/pages/inbounds/qr/capacity';
import { downloadOpenVPN, headingOf, serverValue } from '../loginHelpers';
import { CISCO_APPS, OPENVPN_APPS, type LoginApp } from '../loginApps';
import { groupLoginsByCredentials, rawView, type OpenVPNProfile } from '../subPageModel';
import GlassIcon, { type GlassIconName } from './GlassIcon';
import { allGlassApps, detectGlassPlatform, localDigits, type GlassPlatform } from './glassModel';

type Copy = (value: string, done?: string) => void;

interface GlassToolsProps {
  data: SubPageData;
  lang: string;
  stopped: boolean;
  clientNames: string[];
  onCopy: Copy;
  onSay: (text: string) => void;
}

const PLATFORM_KEYS: Record<GlassPlatform, string> = {
  android: 'subscription.platformAndroid',
  ios: 'subscription.platformIos',
  windows: 'subscription.platformWindows',
};

const GUIDE_KEYS = [
  'subscription.guideInstall',
  'subscription.guideAdd',
  'subscription.guideConnect',
];

function IconButton({
  icon,
  label,
  onClick,
  pressed,
}: {
  icon: GlassIconName;
  label: string;
  onClick: () => void;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      className="icon"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={onClick}
    >
      <GlassIcon name={icon} />
    </button>
  );
}

function Fold({
  title,
  icon,
  open,
  children,
}: {
  title: string;
  icon: GlassIconName;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details open={open}>
      <summary>
        <span className="row">
          <GlassIcon name={icon} />
          <span>{title}</span>
        </span>
        <GlassIcon name="arrow" />
      </summary>
      <div className="inside">{children}</div>
    </details>
  );
}

function Field({
  label,
  value,
  secret,
  download,
  onCopy,
  onQr,
}: {
  label: string;
  value: string;
  secret?: boolean;
  download?: string;
  onCopy: Copy;
  onQr?: () => void;
}) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(!secret);
  return (
    <div className="field">
      <div className="value">{shown ? value : '••••••••'}</div>
      {secret && (
        <IconButton
          icon={shown ? 'hide' : 'eye'}
          label={t('subscription.showPassword')}
          pressed={shown}
          onClick={() => setShown(!shown)}
        />
      )}
      {download && (
        <a
          href={download}
          className="icon"
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${t('download')}: ${label}`}
          title={`${t('download')}: ${label}`}
        >
          <GlassIcon name="down" />
        </a>
      )}
      <IconButton icon="copy" label={`${t('copy')}: ${label}`} onClick={() => onCopy(value)} />
      {onQr && <IconButton icon="qr" label={`QR: ${label}`} onClick={onQr} />}
    </div>
  );
}

function LoginAppLinks({ apps }: { apps: readonly LoginApp[] }) {
  const { t } = useTranslation();
  return (
    <div className="row wrap">
      {apps.map((app) => (
        <a key={app.key} href={app.url} target="_blank" rel="noopener noreferrer">
          {app.icon}
          <span>{t(app.labelKey)}</span>
        </a>
      ))}
    </div>
  );
}

// One protocol's own part of a login box: what it is, how to set it up, then what it needs.
function LoginPart({
  title,
  icon,
  hint,
  apps,
  children,
}: {
  title: string;
  icon: GlassIconName;
  hint: string;
  apps: readonly LoginApp[];
  children: ReactNode;
}) {
  return (
    <div className="part">
      {title && (
        <h3 className="row">
          <GlassIcon name={icon} />
          <bdi>{title}</bdi>
        </h3>
      )}
      {hint && <small>{hint}</small>}
      {hint && <LoginAppLinks apps={apps} />}
      {children}
    </div>
  );
}

function configRows(links: string[], remarks: string[], clientNames: string[]) {
  const rows = links.map((link, i) => {
    const parts = parseLinkParts(link);
    const name = parts?.remark || remarks[i] || `Link ${i + 1}`;
    const isWireguard = link.startsWith('wireguard://') || link.startsWith('wg://');
    const config = isWireguard
      ? wireguardConfigFromLink(link, name)
      : link.startsWith('vpn://')
        ? amneziawgConfigFromLink(link)
        : '';
    return { link, name, protocol: parts?.protocol ?? '', config, fileName: '' };
  });
  const files = rows.filter((row) => row.config);
  const fileNames = wireguardFileNames(
    files.map((row) => row.name),
    files.map((row) => clientNameInRemark(row.name, clientNames)),
  );
  files.forEach((row, i) => {
    row.fileName = fileNames[i];
  });
  return rows;
}

export default function GlassTools({
  data,
  lang,
  stopped,
  clientNames,
  onCopy,
  onSay,
}: GlassToolsProps) {
  const { t } = useTranslation();
  const links = useMemo(() => data.links ?? [], [data.links]);
  const logins = data.ciscoLogins ?? [];
  const profiles = data.openvpnProfiles ?? [];
  // Neither cisco nor OpenVPN gives a link an app can import, so a customer
  // with only those two is offered no link, QR or V2Ray-family app.
  const importable = links.length > 0 || logins.length + profiles.length === 0;
  const subUrl = importable ? (data.subUrl ?? '') : '';

  const apps = subUrl
    ? allGlassApps({ subUrl, sId: data.sId ?? '', subTitle: data.subTitle ?? '' })
    : [];
  const platforms = (Object.keys(PLATFORM_KEYS) as GlassPlatform[]).filter((p) =>
    apps.some((app) => app.platform === p),
  );
  const [picked, setPicked] = useState(() =>
    detectGlassPlatform(navigator.userAgent, navigator.maxTouchPoints),
  );
  const platform = platforms.includes(picked) ? picked : platforms[0];

  const groups = groupLoginsByCredentials(logins, profiles);
  const bothProtocols = logins.length > 0 && profiles.length > 0;
  // How to set a protocol up is told once, in the first box that has it.
  const firstCisco = groups.findIndex((group) => group.logins.length > 0);
  const firstOpenVPN = groups.findIndex((group) => group.profiles.length > 0);
  const loginTitle = bothProtocols
    ? t('subscription.loginsTitleBoth')
    : t(logins.length > 0 ? 'subscription.ciscoTitle' : 'subscription.openvpnTitle');

  const configs = useMemo(
    () => configRows(links, data.linkRemarks ?? [], clientNames),
    [links, data.linkRemarks, clientNames],
  );
  const formats = [
    { label: 'JSON', url: data.subJsonUrl },
    { label: 'Clash / Mihomo', url: data.subClashUrl },
  ].filter((f): f is { label: string; url: string } => importable && !!f.url);

  const [busy, setBusy] = useState('');
  const download = async (profile: OpenVPNProfile) => {
    setBusy(profile.url ?? '');
    const failure = await downloadOpenVPN(profile);
    setBusy('');
    if (failure) onSay(t(failure));
  };

  const dialog = useRef<HTMLDialogElement>(null);
  const [qr, setQr] = useState({ title: '', value: '' });
  const showQr = (title: string, value: string) => {
    setQr({ title, value });
    dialog.current?.showModal();
  };
  const saveQr = () => {
    const canvas = dialog.current?.querySelector('canvas');
    if (!canvas) return;
    const anchor = document.createElement('a');
    anchor.href = canvas.toDataURL('image/png');
    anchor.download = `${qr.title || 'qrcode'}.png`;
    anchor.click();
  };

  const announce = data.announce ?? '';
  const updateHours = Number(data.subUpdates || 0);
  if (!announce && !subUrl && groups.length === 0 && configs.length === 0) return null;

  return (
    <section className="glass stack">
      {announce && (
        <Fold title={t('subscription.announcement')} icon="bell" open>
          <p className="notice" dir="auto">
            {localDigits(announce, lang)}
          </p>
        </Fold>
      )}
      {platform && (
        <>
          <div className="row">
            <GlassIcon name="phone" />
            <h2>{t('subscription.addToApp')}</h2>
          </div>
          <div className="tabs">
            {platforms.map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={p === platform}
                onClick={() => setPicked(p)}
              >
                {t(PLATFORM_KEYS[p])}
              </button>
            ))}
          </div>
          <div className="list" key={platform}>
            {apps
              .filter((app) => app.platform === platform)
              .map((app) => (
                <div className="row" key={app.id}>
                  <bdi className="grow">{app.name}</bdi>
                  {app.open && (
                    <a
                      href={app.open}
                      className={stopped ? undefined : 'primary'}
                      aria-label={`${t('add')}: ${app.name}`}
                    >
                      <GlassIcon name="plus" />
                      <span>{t('add')}</span>
                    </a>
                  )}
                  {app.download && (
                    <a
                      href={app.download}
                      className="icon"
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`${t('download')}: ${app.name}`}
                      title={`${t('download')}: ${app.name}`}
                    >
                      <GlassIcon name="down" />
                    </a>
                  )}
                </div>
              ))}
          </div>
          <Fold title={t('subscription.guideTitle')} icon="guide">
            <ol>
              {GUIDE_KEYS.map((step, i) => (
                <li key={step}>
                  <b>{new Intl.NumberFormat(lang).format(i + 1)}</b>
                  <span>{t(step)}</span>
                </li>
              ))}
            </ol>
          </Fold>
        </>
      )}
      {subUrl && (
        <div className="stack">
          <div className="row wrap">
            <GlassIcon name="link" />
            <h2>{t('subscription.linkTitle')}</h2>
            {updateHours > 0 && (
              <small>
                {t('subscription.updateInterval', {
                  hours: new Intl.NumberFormat(lang).format(updateHours),
                })}
              </small>
            )}
          </div>
          <Field
            label={t('subscription.linkTitle')}
            value={subUrl}
            onCopy={onCopy}
            onQr={() => showQr(t('subscription.linkTitle'), subUrl)}
          />
          {formats.map((f) => (
            <div key={f.label}>
              <div className="label">
                <bdi>{f.label}</bdi>
              </div>
              <Field
                label={f.label}
                value={f.url}
                download={rawView(f.url)}
                onCopy={onCopy}
                onQr={() => showQr(f.label, f.url)}
              />
            </div>
          ))}
        </div>
      )}
      {groups.length > 0 && (
        <Fold title={loginTitle} icon="key" open={!importable}>
          {groups.map((group, g) => (
            <div className="entry" key={JSON.stringify([group.username, group.password])}>
              {group.logins.length > 0 && (
                <LoginPart
                  title={bothProtocols ? t('subscription.ciscoTitle') : ''}
                  icon="globe"
                  hint={g === firstCisco ? t('subscription.ciscoHint') : ''}
                  apps={CISCO_APPS}
                >
                  {group.logins.map((login, i) => {
                    const server = serverValue(login);
                    const heading = localDigits(headingOf(login, t), lang);
                    return (
                      <div key={`${server}-${i}`}>
                        <div className="label">
                          <bdi>{heading || t('subscription.ciscoServer')}</bdi>
                        </div>
                        <Field label={server} value={server || '-'} onCopy={onCopy} />
                      </div>
                    );
                  })}
                </LoginPart>
              )}
              {group.profiles.length > 0 && (
                <LoginPart
                  title={bothProtocols ? t('subscription.openvpnTitle') : ''}
                  icon="key"
                  hint={g === firstOpenVPN ? t('subscription.openvpnHint') : ''}
                  apps={OPENVPN_APPS}
                >
                  {group.profiles.map((profile, i) => {
                    const name = profile.label || t('subscription.openvpnProfile');
                    return (
                      <div className="row spread" key={`${profile.url ?? ''}-${i}`}>
                        <bdi className="grow">{localDigits(name, lang)}</bdi>
                        <button
                          type="button"
                          aria-label={`${t('subscription.openvpnDownload')}: ${name}`}
                          disabled={!profile.url || busy === profile.url}
                          onClick={() => void download(profile)}
                        >
                          <GlassIcon name="down" />
                          <span>{t('subscription.openvpnDownload')}</span>
                        </button>
                      </div>
                    );
                  })}
                </LoginPart>
              )}
              <div className="part">
                {group.username && (
                  <div>
                    <div className="label">{t('subscription.loginUsername')}</div>
                    <Field
                      label={t('subscription.loginUsername')}
                      value={group.username}
                      onCopy={onCopy}
                    />
                  </div>
                )}
                {group.password && (
                  <div>
                    <div className="label">{t('subscription.loginPassword')}</div>
                    <Field
                      label={t('subscription.loginPassword')}
                      value={group.password}
                      secret
                      onCopy={onCopy}
                    />
                  </div>
                )}
                {group.logins.length > 0 && group.profiles.length > 0 && (
                  <small>{t('subscription.loginSharedNote')}</small>
                )}
              </div>
            </div>
          ))}
        </Fold>
      )}
      {configs.length > 0 && (
        <Fold
          title={`${t('subscription.tabConfigs')} (${new Intl.NumberFormat(lang).format(configs.length)})`}
          icon="layers"
        >
          <button
            type="button"
            className="full"
            onClick={() => onCopy(links.join('\n'), t('subscription.copyAllConfigsCopied'))}
          >
            <GlassIcon name="copy" />
            <span>{t('subscription.copyAllConfigs')}</span>
          </button>
          <div className="list">
            {configs.map((row, i) => (
              <div className="row" key={`${row.link}-${i}`}>
                <div className="grow">
                  <bdi>{localDigits(row.name, lang)}</bdi>
                  <div className="sub">
                    <bdi>{row.protocol}</bdi>
                  </div>
                </div>
                {row.config && (
                  <IconButton
                    icon="down"
                    label={`${t('download')}: ${row.name}`}
                    onClick={() => FileManager.downloadTextFile(row.config, row.fileName)}
                  />
                )}
                {!isPostQuantumLink(row.link) && (
                  <IconButton
                    icon="qr"
                    label={`QR: ${row.name}`}
                    onClick={() => showQr(row.name, row.link)}
                  />
                )}
                <IconButton
                  icon="copy"
                  label={`${t('copy')}: ${row.name}`}
                  onClick={() => onCopy(row.link)}
                />
              </div>
            ))}
          </div>
        </Fold>
      )}
      {/* A click on the backdrop lands on the dialog itself; Escape closes it natively. */}
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/click-events-have-key-events */}
      <dialog
        ref={dialog}
        aria-label={qr.title}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current?.close();
        }}
      >
        <div className="row spread">
          <h2 dir="auto">{qr.title}</h2>
          <IconButton icon="close" label={t('close')} onClick={() => dialog.current?.close()} />
        </div>
        <div className="qr">
          {qr.value && fitsInQrCode(qr.value) && (
            <QRCode
              value={qr.value}
              size={240}
              type="canvas"
              errorLevel="L"
              marginSize={2}
              bordered={false}
              color="#000000"
              bgColor="#ffffff"
            />
          )}
        </div>
        {fitsInQrCode(qr.value) ? (
          <>
            <p className="sub">{t('subscription.qrHint')}</p>
            <button type="button" className="full" onClick={saveQr}>
              <GlassIcon name="down" />
              <span>{t('subscription.saveQr')}</span>
            </button>
          </>
        ) : (
          <p className="sub">{t('qrTooLong')}</p>
        )}
      </dialog>
    </section>
  );
}
