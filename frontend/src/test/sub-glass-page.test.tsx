import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';

import GlassPage from '@/pages/sub/glass/GlassPage';
import {
  customerName,
  detectGlassPlatform,
  formatBytes,
  formatDay,
  localDigits,
} from '@/pages/sub/glass/glassModel';
import { settleLanguage } from '@/pages/sub/glass/language';
import { CookieManager } from '@/utils';
import { renderWithProviders } from './test-utils';

const GB = 1024 ** 3;
const NOW = Date.UTC(2026, 11, 29, 9);
const ALI = { email: 'ali', username: 'ali', password: 'pw-ali' };
const cisco = (server: string, more = {}) => ({ ...ALI, server, port: 4443, ...more });
const ovpn = (label: string) => ({
  ...ALI,
  label,
  fileName: `${label}.ovpn`,
  url: `/sub/abc/openvpn/${label}.ovpn`,
});

function show(data: SubPageData) {
  return renderWithProviders(
    <GlassPage
      data={{
        sId: 'abc',
        enabled: true,
        subUrl: 'https://s.example.com/abc',
        links: ['vless://u@h.example.com:443?type=tcp#One'],
        ...data,
      }}
      lang="en-US"
      now={NOW}
      onLangChange={() => {}}
    />,
  );
}

const pageText = () => document.body.textContent ?? '';
const entries = () => Array.from(document.querySelectorAll<HTMLElement>('.entry'));

function catchDownloads() {
  URL.createObjectURL = vi.fn(() => 'blob:download');
  URL.revokeObjectURL = vi.fn();
  const saved: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push(this.download);
  });
  return saved;
}

const { createObjectURL, revokeObjectURL } = URL;
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = revokeObjectURL;
});

describe('the subscription page', () => {
  // The owner wants no brand on the page until a title is typed in the settings.
  it('is headed by the title from the settings, or by a plain one', () => {
    show({});
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Subscription info');
    cleanup();
    show({ subTitle: 'Sample VPN' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Sample VPN');
    expect(document.title).toBe('Sample VPN');
  });

  it('opens light and remembers the theme the customer picked', () => {
    const theme = () => document.querySelector('.glass-page')?.getAttribute('data-theme');
    show({});
    expect(theme()).toBe('light');
    fireEvent.click(screen.getByRole('button', { name: 'Theme' }));
    expect(theme()).toBe('dark');
    cleanup();
    show({});
    expect(theme()).toBe('dark');
  });

  it('wears the infinity badge only on an unlimited, working subscription', () => {
    const badge = () => document.querySelector('.infinity');
    show({ totalByte: 0 });
    expect(badge()).not.toBeNull();
    cleanup();
    show({ totalByte: 10 * GB });
    expect(badge()).toBeNull();
    cleanup();
    show({ totalByte: 0, enabled: false });
    expect(badge()).toBeNull();
  });

  // An app cannot import a cisco or OpenVPN account, so its link would be a dead end.
  it('offers no link or app to a customer with only logins', () => {
    show({ links: [], ciscoLogins: [cisco('vpn.example.com')] });
    expect(pageText()).not.toContain('https://s.example.com/abc');
    expect(pageText()).not.toContain('V2RayNG');
    expect(pageText()).toContain('vpn.example.com');
  });
});

describe('the configs on the subscription page', () => {
  const openQr = (name: string) => {
    fireEvent.click(screen.getByRole('button', { name: `QR: ${name}`, hidden: true }));
    return document.querySelector('dialog')!;
  };

  it('names a link that carries no name from the name the server sent for it', () => {
    show({
      links: [
        'vless://u@h.example.com:443?type=tcp#One',
        'tg://proxy?server=203.0.113.7&port=8443&secret=ee00',
      ],
      linkRemarks: ['', 'mt-sub-user'],
    });
    expect(pageText()).toContain('mt-sub-user');
    expect(pageText()).not.toContain('Link 2');
  });

  // A QR code holds 2953 bytes; past that the drawing library throws and blanks the page.
  it('says a link is too long for a QR code instead of drawing it', () => {
    HTMLDialogElement.prototype.showModal ??= () => {};
    const long = (size: number) => `vless://${'a'.repeat(size)}`;
    show({ links: [long(2945), long(2946)] });
    expect(openQr('Link 1').querySelector('canvas')).not.toBeNull();
    const dialog = openQr('Link 2');
    expect(dialog.querySelector('canvas')).toBeNull();
    expect(dialog.textContent).toMatch(/Too long to display as a QR code/);
  });

  it('gives a support button only an address a browser may open safely', () => {
    show({ subSupportUrl: 'javascript:alert(1)' });
    expect(screen.queryByText('Support')).toBeNull();
    cleanup();
    show({ subSupportUrl: 'https://t.me/sample' });
    expect(screen.getByText('Support')).toBeTruthy();
  });
});

describe('the logins on the subscription page', () => {
  it('shows a login shared by both protocols once, with the note that it opens both', () => {
    show({ ciscoLogins: [cisco('a.example.ir')], openvpnProfiles: [ovpn('Germany')] });
    expect(entries()).toHaveLength(1);
    expect(entries()[0].textContent).toMatch(/work for both Cisco and OpenVPN/);
    expect(screen.getByText('Cisco AnyConnect & OpenVPN')).toBeTruthy();
    cleanup();
    show({ ciscoLogins: [cisco('a.example.ir')] });
    expect(pageText()).not.toMatch(/work for both/);
  });

  // The owner wants each protocol under its own name, and the shared login after both.
  it('puts each protocol in its own part and the login under both', () => {
    show({ ciscoLogins: [cisco('a.example.ir')], openvpnProfiles: [ovpn('Germany')] });
    const [first, second, login, ...rest] = [...entries()[0].querySelectorAll('.part')];
    expect(rest).toHaveLength(0);
    expect(first.querySelector('h3')?.textContent).toBe('Cisco AnyConnect');
    expect(first.textContent).toContain('a.example.ir');
    expect(first.textContent).not.toContain('Germany');
    expect(second.querySelector('h3')?.textContent).toBe('OpenVPN');
    expect(second.textContent).toContain('Germany');
    expect(login.textContent).toContain('ali');
  });

  it('keeps two clients’ logins apart', () => {
    const reza = { username: 'reza', password: 'pw-reza' };
    show({ ciscoLogins: [cisco('a.example.ir'), cisco('b.example.ir', reza)] });
    const [first, second] = entries();
    expect(first.textContent).toContain('a.example.ir');
    expect(second.textContent).toContain('reza');
    expect(second.textContent).not.toContain('a.example.ir');
  });

  it('names a server by its family, its number or plainly', () => {
    show({
      ciscoLogins: [
        cisco('six.example.ir', { label: 'IPv6', family: 'v6' }),
        cisco('two.example.ir', { label: '2' }),
        cisco('plain.example.ir'),
      ],
    });
    const labels = [...entries()[0].querySelectorAll('.label')].map((l) => l.textContent);
    expect(labels.slice(0, 3)).toEqual(['Over IPv6', '2', 'Server']);
  });

  // "2001:db8::7:4443" is a different address, not a port; 443 is what clients dial anyway.
  it('writes a server the way an AnyConnect client reads it', () => {
    show({
      ciscoLogins: [
        cisco('2001:db8::7'),
        cisco('[2001:db8::8]'),
        cisco('web.example.ir', { port: 443 }),
      ],
    });
    const values = [...document.querySelectorAll('.entry .value')].map((v) => v.textContent);
    expect(values.slice(0, 3)).toEqual([
      '[2001:db8::7]:4443',
      '[2001:db8::8]:4443',
      'web.example.ir',
    ]);
  });

  it('hides the password but copies it from its own button', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, userAgent: '', clipboard: { writeText } });
    vi.stubGlobal('isSecureContext', true);
    show({ ciscoLogins: [cisco('a.example.ir')] });
    expect(pageText()).not.toContain('pw-ali');
    fireEvent.click(screen.getByRole('button', { name: 'Copy: Password' }));
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith('pw-ali'));
  });

  it('saves an OpenVPN file under the name the server chose', async () => {
    const saved = catchDownloads();
    const fetchMock = vi.fn().mockResolvedValue(new Response('client\n'));
    vi.stubGlobal('fetch', fetchMock);
    show({ openvpnProfiles: [ovpn('Germany'), ovpn('Netherlands')] });
    fireEvent.click(screen.getByRole('button', { name: /Netherlands/ }));
    await waitFor(() => expect(saved).toEqual(['Netherlands.ovpn']));
    expect(fetchMock).toHaveBeenCalledWith('/sub/abc/openvpn/Netherlands.ovpn', {
      credentials: 'same-origin',
    });
  });

  // A server without openvpn told the customer to try again in a minute, forever;
  // a reason no wait will fix sends them to support instead.
  it.each([
    ['', 503, /not ready yet/i],
    ['notInstalled', 503, /not set up on this server/i],
    ['noAddress', 500, /no address set/i],
    ['invalid', 500, /settings for this connection are invalid/i],
  ])('says why when the server has no file (%s)', async (reason, status, text) => {
    const saved = catchDownloads();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ reason }), { status })),
    );
    show({ openvpnProfiles: [ovpn('Germany')] });
    fireEvent.click(screen.getByRole('button', { name: /Germany/ }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(text));
    expect(saved).toEqual([]);
  });
});

describe('the tunnel files on the subscription page', () => {
  const wireguard = (remark: string) =>
    `wireguard://cHJpdmF0ZQ@203.0.113.5:51820?publickey=cHVibGlj&address=10.0.0.2%2F32#${encodeURIComponent(remark)}`;
  const names = () => {
    const saved = catchDownloads();
    for (const button of screen.getAllByRole('button', { name: /^Download: / }))
      fireEvent.click(button);
    return saved;
  };

  // A hosts-first subscription pairs only the first link with the client's email.
  it("are named after the page's one client and the config's country", () => {
    show({
      links: [
        wireguard('🇩🇪 De - Epic-vpnPromax · IPv6'),
        wireguard('🇩🇪 De - Epic-vpnPromax · IPv4'),
        wireguard('🇫🇷 Fr - Epic-vpnPromax'),
      ],
      emails: ['Epic-vpnPromax', '', ''],
    });
    expect(names()).toEqual([
      'Epic-vpnPro-DE1.conf',
      'Epic-vpnPro-DE2.conf',
      'Epic-vpnProm-FR.conf',
    ]);
  });

  it('are never named after a client their remark does not carry', () => {
    show({ links: [wireguard('🇩🇪 De - bob')], emails: ['alice'] });
    expect(names()).toEqual(['De-bob-DE.conf']);
  });
});

describe('the page model', () => {
  it('tells an iPad from a Mac by its touch screen', () => {
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
    expect(detectGlassPlatform(mac, 5)).toBe('ios');
    expect(detectGlassPlatform(mac, 0)).toBe('android');
    expect(detectGlassPlatform('Mozilla/5.0 (Windows NT 10.0)', 0)).toBe('windows');
  });

  it('writes sizes and Jalali dates the way the reader expects', () => {
    expect(formatBytes(62.25 * GB, 'en-US')).toEqual({ value: '62.3', unit: 'GB' });
    expect(formatBytes(0, 'fa-IR')).toEqual({ value: '۰', unit: 'گیگابایت' });
    expect(formatDay(NOW, 'fa-IR', false)).toBe('۸ دی ۱۴۰۵');
    expect(formatDay(NOW, 'en-US', false)).toBe('December 29, 2026');
  });

  it('keeps a name with Latin letters as the customer has to type it', () => {
    expect(localDigits('آلمان 12', 'fa-IR')).toBe('آلمان ۱۲');
    expect(localDigits('user_12', 'fa-IR')).toBe('user_12');
    expect(customerName('a12:user')).toBe('user');
  });

  it('opens in Persian in Iran unless the customer chose a language', () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      timeZone: 'Asia/Tehran',
    } as Intl.ResolvedDateTimeFormatOptions);
    CookieManager.setCookie('subLang', 'en-US', 1);
    localStorage.setItem('sub-page-language', 'en-US');
    settleLanguage();
    expect(CookieManager.getCookie('subLang')).toBe('en-US');
    localStorage.clear();
    settleLanguage();
    expect(CookieManager.getCookie('subLang')).toBe('fa-IR');
  });
});
