import type { TFunction } from 'i18next';

import type { CiscoLogin, OpenVPNProfile } from './subPageModel';

// The panel's mark is English ("IPv6"); a pair it labels by family is named in the
// page's language instead, and any other label ("1", "2") is shown as sent.
export function headingOf(login: CiscoLogin, t: TFunction): string {
  if (login.family === 'v6') return t('subscription.ciscoFamilyV6');
  if (login.family === 'v4') return t('subscription.ciscoFamilyV4');
  return login.label ?? '';
}

// An AnyConnect client dials 443 when no port is given, so an inbound on 443 is typed as
// a bare hostname: ":443" would have the customer type a port they do not need.
export function serverValue(login: CiscoLogin): string {
  const raw = login.server ?? '';
  if (!raw) return '';
  // A bare IPv6 address is bracketed, or the port would read as one more group of it.
  const host = raw.includes(':') && !raw.startsWith('[') ? `[${raw}]` : raw;
  return login.port && login.port !== 443 ? `${host}:${login.port}` : host;
}

// Why the server has no file, as it answers; only an inbound that has not
// started yet is worth trying again in a minute.
const REASON_KEYS: Record<string, string> = {
  notStarted: 'subscription.openvpnNotReady',
  notInstalled: 'subscription.openvpnNotInstalled',
  noAddress: 'subscription.openvpnNoAddress',
  invalid: 'subscription.openvpnInvalid',
};

async function failureKey(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    const reason = (body as { reason?: unknown } | null)?.reason;
    if (typeof reason === 'string' && Object.hasOwn(REASON_KEYS, reason))
      return REASON_KEYS[reason];
  } catch {
    // An older panel or a proxy answered with no reason; the generic text stays.
  }
  return 'subscription.openvpnNotReady';
}

// Fetched on click, not built into the page: the file embeds the server's shared key.
// Answers the translation key of what went wrong, or '' once the file is saved.
export async function downloadOpenVPN(profile: OpenVPNProfile): Promise<string> {
  try {
    const response = await fetch(profile.url ?? '', { credentials: 'same-origin' });
    if (!response.ok) return await failureKey(response);
    const href = URL.createObjectURL(await response.blob());
    const anchor = document.createElement('a');
    anchor.href = href;
    anchor.download = profile.fileName || 'vpn.ovpn';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    // Revoking straight away cancels the download in Safari, which has not
    // read the blob yet when click() returns.
    window.setTimeout(() => URL.revokeObjectURL(href), 1000);
    return '';
  } catch {
    // The request itself failed; saying so beats a download that silently does not happen.
    return 'subscription.openvpnNotReady';
  }
}
