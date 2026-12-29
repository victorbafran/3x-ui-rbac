import type { ReactNode } from 'react';
import {
  AndroidOutlined,
  AppleOutlined,
  DesktopOutlined,
  DownloadOutlined,
} from '@ant-design/icons';

export interface LoginApp {
  key: string;
  icon: ReactNode;
  labelKey: string;
  url: string;
}

// Where a customer gets a client that speaks AnyConnect. The V2Ray-family
// apps the rest of the subscription page recommends cannot talk to ocserv at
// all, so without these the page names two apps and leaves the customer to
// find them.
//
// Cisco's own app is the one to lead with: it is the reference client and is
// in both stores. OpenConnect is the open alternative, and the maintained
// Android build lives on F-Droid — the Play listing (app.openconnect) has not
// been updated since 2015.
export const CISCO_APPS: readonly LoginApp[] = [
  {
    key: 'cisco-android',
    icon: <AndroidOutlined aria-hidden />,
    labelKey: 'subscription.ciscoAppAndroid',
    url: 'https://play.google.com/store/apps/details?id=com.cisco.anyconnect.vpn.android.avf',
  },
  {
    key: 'cisco-ios',
    icon: <AppleOutlined aria-hidden />,
    labelKey: 'subscription.ciscoAppIos',
    url: 'https://apps.apple.com/app/id1135064690',
  },
  {
    key: 'openconnect-android',
    icon: <DownloadOutlined aria-hidden />,
    labelKey: 'subscription.ciscoAppOpenConnect',
    url: 'https://f-droid.org/packages/net.openconnect_vpn.android/',
  },
];

// OpenVPN's own client is the one to lead with. Unlike the V2Ray-family apps
// the rest of this page recommends, nothing else on a phone opens a .ovpn
// file reliably, so a customer who is not told where to get it downloads a
// file their phone has no idea what to do with.
export const OPENVPN_APPS: readonly LoginApp[] = [
  {
    key: 'openvpn-android',
    icon: <AndroidOutlined aria-hidden />,
    labelKey: 'subscription.openvpnAppAndroid',
    url: 'https://play.google.com/store/apps/details?id=net.openvpn.openvpn',
  },
  {
    key: 'openvpn-ios',
    icon: <AppleOutlined aria-hidden />,
    labelKey: 'subscription.openvpnAppIos',
    url: 'https://apps.apple.com/app/id590379981',
  },
  {
    key: 'openvpn-desktop',
    icon: <DesktopOutlined aria-hidden />,
    labelKey: 'subscription.openvpnAppDesktop',
    url: 'https://openvpn.net/client/',
  },
];
