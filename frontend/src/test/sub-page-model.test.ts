import { describe, expect, it } from 'vitest';

import {
  buildSubApps,
  daysUntil,
  groupLoginsByCredentials,
  resolveSubStatus,
} from '@/pages/sub/subPageModel';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 8, 15, 12, 0, 0);

describe('resolveSubStatus', () => {
  const base = { enabled: true, usedByte: 10, totalByte: 100, expireMs: NOW + DAY };

  it.each([
    [
      'disabled wins over expiry and quota',
      { ...base, enabled: false, expireMs: NOW - DAY },
      'disabled',
    ],
    ['expired at the expiry instant', { ...base, expireMs: NOW }, 'expired'],
    ['expired beats depleted', { ...base, usedByte: 100, expireMs: NOW - DAY }, 'expired'],
    ['depleted once usage reaches the quota', { ...base, usedByte: 100 }, 'depleted'],
    [
      'unlimited with neither quota nor expiry',
      { ...base, totalByte: 0, expireMs: 0 },
      'unlimited',
    ],
    ['active without quota but with a future expiry', { ...base, totalByte: 0 }, 'active'],
    ['active inside quota and before expiry', base, 'active'],
  ] as const)('%s', (_name, input, want) => {
    expect(resolveSubStatus(input, NOW)).toBe(want);
  });
});

describe('daysUntil', () => {
  it('is null for a subscription that never expires', () => {
    expect(daysUntil(0, NOW)).toBeNull();
  });

  it('rounds the last partial day up to 1', () => {
    expect(daysUntil(NOW + 3 * 3_600_000, NOW)).toBe(1);
  });

  it('counts whole days', () => {
    expect(daysUntil(NOW + 23 * DAY, NOW)).toBe(23);
  });

  it('stays at 0 after expiry', () => {
    expect(daysUntil(NOW - DAY, NOW)).toBe(0);
  });
});

describe('buildSubApps', () => {
  const subUrl = 'https://sub.example.com/sub/abc';
  const encSub = encodeURIComponent(subUrl);
  const sub = { subUrl, sId: 'abc', subTitle: 'Nova Net' };

  it('offers Android and iOS app lists only', () => {
    expect(Object.keys(buildSubApps(sub))).toEqual(['android', 'ios']);
  });

  it('gives every Android app a one-tap import link', () => {
    expect(buildSubApps(sub).android).toEqual([
      { name: 'V2Box', url: `v2box://install-sub?url=${encSub}&name=abc` },
      { name: 'V2RayNG', url: `v2rayng://install-config?url=${encSub}` },
      { name: 'Sing-box', url: `sing-box://import-remote-profile?url=${encSub}#Nova%20Net` },
      { name: 'V2RayTun', url: `v2raytun://import/${subUrl}` },
      { name: 'Happ', url: `happ://add/${subUrl}` },
      { name: 'Incy', url: `incy://add/${subUrl}` },
    ]);
  });

  it('gives every iOS app a one-tap import link', () => {
    const rocket = Buffer.from(`${subUrl}?flag=shadowrocket`).toString('base64');
    expect(buildSubApps(sub).ios).toEqual([
      { name: 'Shadowrocket', url: `shadowrocket://add/sub://${rocket}?remark=Nova%20Net` },
      { name: 'V2Box', url: `v2box://install-sub?url=${encSub}&name=abc` },
      { name: 'Streisand', url: `streisand://import/${encSub}` },
      { name: 'V2RayTun', url: `v2raytun://import/${subUrl}` },
      { name: 'Happ', url: `happ://add/${subUrl}` },
      { name: 'Incy', url: `incy://add/${subUrl}` },
    ]);
  });

  it('names the sing-box profile after the subscription id when there is no title', () => {
    expect(buildSubApps({ ...sub, subTitle: '' }).android[2].url).toBe(
      `sing-box://import-remote-profile?url=${encSub}#abc`,
    );
  });

  it('appends flag=shadowrocket with & when the subscription URL already has a query', () => {
    const withQuery = { ...sub, subUrl: `${subUrl}?token=1` };
    const rocket = Buffer.from(`${subUrl}?token=1&flag=shadowrocket`).toString('base64');
    expect(buildSubApps(withQuery).ios[0].url).toBe(
      `shadowrocket://add/sub://${rocket}?remark=Nova%20Net`,
    );
  });
});

describe('groupLoginsByCredentials', () => {
  const ali = { username: 'ali', password: 'pw-ali' };
  const cisco = (server: string, who = ali) => ({ ...who, server, port: 443 });
  const ovpn = (label: string, who = ali) => ({ ...who, label, url: `/ovpn/${label}` });
  const shape = (groups: ReturnType<typeof groupLoginsByCredentials>) =>
    groups.map((g) => ({
      who: `${g.username}/${g.password}`,
      cisco: g.logins.map((l) => l.server),
      openvpn: g.profiles.map((p) => p.label),
    }));

  // One client on both protocols is the usual subscription: one name, one password.
  it('puts cisco and OpenVPN rows that share a login under one group', () => {
    const groups = groupLoginsByCredentials(
      [cisco('v6.example.ir'), cisco('v4.example.ir')],
      [ovpn('Germany'), ovpn('Finland')],
    );
    expect(shape(groups)).toEqual([
      {
        who: 'ali/pw-ali',
        cisco: ['v6.example.ir', 'v4.example.ir'],
        openvpn: ['Germany', 'Finland'],
      },
    ]);
  });

  // Merging these would hand one client's password to the other's rows.
  it('keeps two clients apart, each with only its own rows', () => {
    const reza = { username: 'reza', password: 'pw-reza' };
    const groups = groupLoginsByCredentials(
      [cisco('a.example.ir'), cisco('b.example.ir', reza)],
      [ovpn('Germany', reza), ovpn('Finland')],
    );
    expect(shape(groups)).toEqual([
      { who: 'ali/pw-ali', cisco: ['a.example.ir'], openvpn: ['Finland'] },
      { who: 'reza/pw-reza', cisco: ['b.example.ir'], openvpn: ['Germany'] },
    ]);
  });

  // The same name with another password is a different login, not the same one.
  it('splits rows whose username matches but whose password does not', () => {
    const groups = groupLoginsByCredentials(
      [cisco('a.example.ir')],
      [ovpn('Germany', { username: 'ali', password: 'other' })],
    );
    expect(shape(groups)).toEqual([
      { who: 'ali/pw-ali', cisco: ['a.example.ir'], openvpn: [] },
      { who: 'ali/other', cisco: [], openvpn: ['Germany'] },
    ]);
  });
});
