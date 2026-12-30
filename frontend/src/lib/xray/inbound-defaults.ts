import { RandomUtil, Wireguard } from '@/utils';
import { generateAwgObfuscation } from '@/lib/xray/amneziawg-obfuscation';

import type { AmneziawgInboundSettings } from '@/schemas/protocols/inbound/amneziawg';
import type { CiscoInboundSettings } from '@/schemas/protocols/inbound/cisco';
import type { OpenVPNInboundSettings } from '@/schemas/protocols/inbound/openvpn';
import type { HttpAccount, HttpInboundSettings } from '@/schemas/protocols/inbound/http';
import type { HysteriaClient, HysteriaInboundSettings } from '@/schemas/protocols/inbound/hysteria';
import {
  MASQUE_DEFAULT_ADDRESS_POOL,
  type MasqueInboundSettings,
} from '@/schemas/protocols/inbound/masque';
import type { MixedInboundSettings } from '@/schemas/protocols/inbound/mixed';
import type { MtprotoClient, MtprotoInboundSettings } from '@/schemas/protocols/inbound/mtproto';
import type {
  ShadowsocksClient,
  ShadowsocksInboundSettings,
} from '@/schemas/protocols/inbound/shadowsocks';
import type { TrojanClient, TrojanInboundSettings } from '@/schemas/protocols/inbound/trojan';
import type { TuicClient, TuicInboundSettings } from '@/schemas/protocols/inbound/tuic';
import type { TunInboundSettings } from '@/schemas/protocols/inbound/tun';
import type { TunnelInboundSettings } from '@/schemas/protocols/inbound/tunnel';
import type { VlessClient, VlessInboundSettings } from '@/schemas/protocols/inbound/vless';
import type { VmessClient, VmessInboundSettings } from '@/schemas/protocols/inbound/vmess';
import type { WireguardInboundSettings } from '@/schemas/protocols/inbound/wireguard';

// Plain-object factories for protocol clients. Each returns a Zod-parsable
// object matching the wire shape. Random fields (id, password, auth,
// email, subId) call RandomUtil at invocation time — pass them in
// `overrides` for deterministic tests or for forms that pre-seed values.
//
// These replace the legacy `new Inbound.<Settings>.<Client>()` constructors
// and the Inbound.ClientBase machinery. Callers no longer carry the
// XrayCommonClass dependency once the swap lands.

interface ClientBaseSeed {
  email?: string;
  subId?: string;
  limitIp?: number;
  totalGB?: number;
  expiryTime?: number;
  enable?: boolean;
  tgId?: number;
  comment?: string;
  reset?: number;
}

interface ClientBase {
  email: string;
  limitIp: number;
  totalGB: number;
  expiryTime: number;
  enable: boolean;
  tgId: number;
  subId: string;
  comment: string;
  reset: number;
}

function clientBase(seed: ClientBaseSeed = {}): ClientBase {
  return {
    email: seed.email ?? RandomUtil.randomLowerAndNum(10),
    limitIp: seed.limitIp ?? 0,
    totalGB: seed.totalGB ?? 0,
    expiryTime: seed.expiryTime ?? 0,
    enable: seed.enable ?? true,
    tgId: seed.tgId ?? 0,
    subId: seed.subId ?? RandomUtil.randomLowerAndNum(16),
    comment: seed.comment ?? '',
    reset: seed.reset ?? 0,
  };
}

export interface VlessClientSeed extends ClientBaseSeed {
  id?: string;
  flow?: VlessClient['flow'];
}

export function createDefaultVlessClient(seed: VlessClientSeed = {}): VlessClient {
  return {
    id: seed.id ?? RandomUtil.randomUUID(),
    flow: seed.flow ?? '',
    ...clientBase(seed),
  };
}

export interface VmessClientSeed extends ClientBaseSeed {
  id?: string;
  security?: VmessClient['security'];
}

export function createDefaultVmessClient(seed: VmessClientSeed = {}): VmessClient {
  return {
    id: seed.id ?? RandomUtil.randomUUID(),
    security: seed.security ?? 'auto',
    alterId: 0,
    ...clientBase(seed),
  };
}

export interface TrojanClientSeed extends ClientBaseSeed {
  password?: string;
}

export function createDefaultTrojanClient(seed: TrojanClientSeed = {}): TrojanClient {
  return {
    password: seed.password ?? RandomUtil.randomSeq(10),
    ...clientBase(seed),
  };
}

export interface ShadowsocksClientSeed extends ClientBaseSeed {
  method?: string;
  password?: string;
  ssMethod?: string;
}

// Shadowsocks clients ship with an empty `method` on single-user inbounds
// (the parent inbound's method is authoritative); only 2022-blake3 multi-
// user inbounds use the per-client method. Callers pass `ssMethod` to seed
// a method-specific password length when creating a multi-user client.
export function createDefaultShadowsocksClient(
  seed: ShadowsocksClientSeed = {},
): ShadowsocksClient {
  const method = seed.method ?? '';
  const password =
    seed.password ??
    RandomUtil.randomShadowsocksPassword(seed.ssMethod ?? '2022-blake3-aes-256-gcm');
  return {
    method,
    password,
    ...clientBase(seed),
  };
}

export interface HysteriaClientSeed extends ClientBaseSeed {
  auth?: string;
}

// A v4 UUID as 32 hex, for Xray reads an exit route out of bytes 6-7: the version
// nibble keeps a plain auth's route at 0x4xxx, clear of every relay id's route.
export function generateHysteriaAuth(): string {
  return RandomUtil.randomUUID().replace(/-/g, '');
}

export function createDefaultHysteriaClient(seed: HysteriaClientSeed = {}): HysteriaClient {
  return {
    auth: seed.auth ?? generateHysteriaAuth(),
    ...clientBase(seed),
  };
}

export interface TuicClientSeed extends ClientBaseSeed {
  uuid?: string;
  id?: string;
  password?: string;
}

export function createDefaultTuicClient(seed: TuicClientSeed = {}): TuicClient {
  const uuid = seed.uuid ?? seed.id ?? RandomUtil.randomUUID();
  return {
    uuid,
    id: uuid,
    password: seed.password ?? RandomUtil.randomSeq(10),
    ...clientBase(seed),
  };
}

// Inbound-settings factories. Each returns a Zod-parsable wire-shape with
// schema defaults already applied — no class instance, no XrayCommonClass.
// Callers (form modals via Step 4, InboundsPage clone via Step 5) call
// these instead of the legacy `Inbound.Settings.getSettings(protocol)`.

export function createDefaultVlessInboundSettings(): VlessInboundSettings {
  return {
    clients: [],
    decryption: 'none',
    encryption: 'none',
    fallbacks: [],
  };
}

export function createDefaultVmessInboundSettings(): VmessInboundSettings {
  return { clients: [] };
}

export function createDefaultTrojanInboundSettings(): TrojanInboundSettings {
  return { clients: [], fallbacks: [] };
}

export interface ShadowsocksInboundSeed {
  method?: ShadowsocksInboundSettings['method'];
  password?: string;
  network?: ShadowsocksInboundSettings['network'];
  ivCheck?: boolean;
}

export function createDefaultShadowsocksInboundSettings(
  seed: ShadowsocksInboundSeed = {},
): ShadowsocksInboundSettings {
  const method = seed.method ?? '2022-blake3-aes-256-gcm';
  return {
    method,
    password: seed.password ?? RandomUtil.randomShadowsocksPassword(method),
    network: seed.network ?? 'tcp,udp',
    clients: [],
    ivCheck: seed.ivCheck ?? false,
  };
}

// Hysteria v1 defaults still emit `version: 2` to match the legacy panel
// constructor — the field discriminates v1 vs v2 inside the same settings
// shape. Callers that explicitly want v1 pass `{ version: 1 }`.
export interface HysteriaInboundSeed {
  version?: 2;
}

export function createDefaultHysteriaInboundSettings(
  seed: HysteriaInboundSeed = {},
): HysteriaInboundSettings {
  return {
    version: seed.version ?? 2,
    clients: [],
  };
}

export function createDefaultProxyAccount(): HttpAccount {
  return { user: RandomUtil.randomLowerAndNum(8), pass: RandomUtil.randomLowerAndNum(12) };
}

export function createDefaultHttpInboundSettings(): HttpInboundSettings {
  return {
    accounts: [createDefaultProxyAccount()],
    allowTransparent: false,
  };
}

export function createDefaultMixedInboundSettings(): MixedInboundSettings {
  return {
    auth: 'password',
    accounts: [createDefaultProxyAccount()],
    udp: false,
    ip: '127.0.0.1',
  };
}

function domainToHex(domain: string): string {
  return Array.from(new TextEncoder().encode(domain))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// generateMtprotoSecret builds an "ee" FakeTLS secret: the marker, 16 random
// bytes (32 hex chars), then the domain encoded as hex. Mirrors the Go
// model.GenerateFakeTLSSecret; the backend re-derives it on save so this is
// only for immediate display in the form.
export function generateMtprotoSecret(domain: string): string {
  return `ee${RandomUtil.randomSeq(32, { type: 'hex' })}${domainToHex(domain)}`;
}

export function createDefaultMtprotoInboundSettings(): MtprotoInboundSettings {
  return {
    fakeTlsDomain: 'www.cloudflare.com',
    clients: [],
  };
}

// createDefaultOpenVPNInboundSettings leaves the address pool empty for the
// same reason as cisco: the panel derives a distinct /24 from the inbound id,
// so two inbounds never hand out the same addresses. The exit is empty too,
// which means this server — a new inbound should serve the country it is
// already in rather than reach for a tunnel nobody has set up yet.
export function createDefaultOpenVPNInboundSettings(): OpenVPNInboundSettings {
  return {
    clients: [],
    network: '',
    netmask: '255.255.255.0',
    dns: ['1.1.1.1', '8.8.8.8'],
    maxClients: 0,
    maxSameClients: 2,
    useTcp: false,
    exit: '',
    ipFamily: '',
    address6: '',
  };
}

// createDefaultCiscoInboundSettings leaves the address pool empty on purpose:
// the panel derives a distinct /24 from the inbound id, so two cisco inbounds
// on one host never hand out the same addresses. Pinning a constant here
// would make the second inbound collide with the first.
export function createDefaultCiscoInboundSettings(): CiscoInboundSettings {
  return {
    clients: [],
    network: '',
    netmask: '255.255.255.0',
    dns: ['1.1.1.1', '8.8.8.8'],
    udpPort: 0,
    disableUdp: false,
    maxClients: 0,
    maxSameClients: 2,
    // Zero is the server's own default for each: MTU 1400, no discovery, and
    // 1800 seconds before a silent phone's session is dropped. An inbound
    // behind an entry server wants 1300 and 90, and the form says so.
    mtu: 0,
    mtuDiscovery: false,
    mobileDpd: 0,
    proxyProtocol: false,
    // No countries by default: once an inbound offers any, ocserv refuses
    // every client that does not name one, so a new inbound must start with
    // the single pool it has always had.
    locations: [],
    certFile: '',
    keyFile: '',
    ipFamily: '',
    address6: '',
  };
}

// createDefaultMtprotoClient seeds a new MTProto client with a fresh FakeTLS
// secret fronting the given domain. Mirrors the WireGuard client default: the
// backend re-derives the secret on save, so this is only for immediate display.
export function createDefaultMtprotoClient(domain: string): Partial<MtprotoClient> {
  return {
    secret: generateMtprotoSecret(domain || 'www.cloudflare.com'),
  };
}

export function createDefaultTunnelInboundSettings(): TunnelInboundSettings {
  return {
    portMap: {},
    allowedNetwork: 'tcp,udp',
    followRedirect: false,
  };
}

export function createDefaultTunInboundSettings(): TunInboundSettings {
  return {
    name: 'xray0',
    mtu: 1500,
    gateway: [],
    dns: [],
    userLevel: 0,
    autoSystemRoutingTable: [],
    autoOutboundsInterface: 'auto',
  };
}

export interface WireguardInboundSeed {
  mtu?: number;
  secretKey?: string;
  noKernelTun?: boolean;
  subnetIp?: string;
  subnetCidr?: number;
}

// WireGuard is multi-client now: a new inbound holds only the server identity
// (secretKey/mtu) and starts with no clients. Clients (peers) are added later
// through the client modal, which generates each one's keypair and a unique
// tunnel address. peers stays empty for backward-compatible parsing.
//
// subnetIp/subnetCidr default to 10.0.0.0/24 here — the same value the Go
// backend has always fallen back to for an inbound with no clients yet — so
// a freshly created inbound shows an explicit, editable value from the
// start (matching AmneziaWG's own subnet field), rather than an empty one
// that silently relies on server-side inference until an admin fills it in.
export function createDefaultWireguardInboundSettings(
  seed: WireguardInboundSeed = {},
): WireguardInboundSettings {
  return {
    mtu: seed.mtu ?? 1420,
    secretKey: seed.secretKey ?? Wireguard.generateKeypair().privateKey,
    peers: [],
    clients: [],
    noKernelTun: seed.noKernelTun ?? false,
    subnetIp: seed.subnetIp ?? '10.0.0.0',
    subnetCidr: seed.subnetCidr ?? 24,
  };
}

// AmneziaWG is multi-client, like WireGuard, and uses the same Curve25519
// keypair format — Wireguard.generateKeypair() works unchanged. Unlike
// WireGuard's Xray-native inbound, the server's publicKey is a real
// persisted field here (the Go backend reads it directly rather than
// re-deriving it), so it's seeded alongside privateKey. The obfuscation
// parameters are randomized per inbound (a static default would give every
// install the same DPI fingerprint), mirroring the Go backend's
// internal/amneziawg.GenerateObfuscation31.
export function createDefaultAmneziawgInboundSettings(): AmneziawgInboundSettings {
  const kp = Wireguard.generateKeypair();
  return {
    server: {
      privateKey: kp.privateKey,
      publicKey: kp.publicKey,
      subnetIp: '10.8.1.0',
      subnetCidr: 24,
      primaryDns: '8.8.8.8',
      secondaryDns: '8.8.4.4',
      externalInterface: '',
      kernelMode: false,
      ipv6Enabled: false,
      ipv6Subnet: '',
      ipv6ExternalInterface: '',
      ...generateAwgObfuscation(),
    },
    clients: [],
  };
}

export function createDefaultMasqueInboundSettings(): MasqueInboundSettings {
  return { clients: [], address: [...MASQUE_DEFAULT_ADDRESS_POOL] };
}

export function createDefaultTuicInboundSettings(): TuicInboundSettings {
  return {
    server: {
      certificate: '',
      private_key: '',
      congestion_control: 'bbr',
      alpn: ['h3', 'spdy/3.1'],
      udp_relay_mode: 'native',
      zero_rtt_handshake: true,
      log_level: 'info',
      max_idle_time: 15,
      authentication_timeout: 3,
      max_udp_relay_packet_size: 1500,
      sni: '',
    },
    clients: [],
  };
}

// Protocol-aware dispatch over every inbound-settings factory. Mirrors
// the legacy `Inbound.Settings.getSettings(protocol)` dispatcher, but
// returns a plain Zod-parsable object instead of a class instance.
// Callers swapping off the class hierarchy use this in place of
// `getSettings(p)` + `.toJson()`.
export type AnyInboundSettings =
  | VlessInboundSettings
  | VmessInboundSettings
  | TrojanInboundSettings
  | ShadowsocksInboundSettings
  | HysteriaInboundSettings
  | HttpInboundSettings
  | MixedInboundSettings
  | TunInboundSettings
  | TunnelInboundSettings
  | WireguardInboundSettings
  | MtprotoInboundSettings
  | AmneziawgInboundSettings
  | TuicInboundSettings
  | MasqueInboundSettings;

export function createDefaultInboundSettings(protocol: string): AnyInboundSettings | null {
  switch (protocol) {
    case 'vless':
      return createDefaultVlessInboundSettings();
    case 'vmess':
      return createDefaultVmessInboundSettings();
    case 'trojan':
      return createDefaultTrojanInboundSettings();
    case 'shadowsocks':
      return createDefaultShadowsocksInboundSettings();
    case 'hysteria':
      return createDefaultHysteriaInboundSettings();
    case 'http':
      return createDefaultHttpInboundSettings();
    case 'mixed':
      return createDefaultMixedInboundSettings();
    case 'tunnel':
      return createDefaultTunnelInboundSettings();
    case 'tun':
      return createDefaultTunInboundSettings();
    case 'wireguard':
      return createDefaultWireguardInboundSettings();
    case 'mtproto':
      return createDefaultMtprotoInboundSettings();
    case 'amneziawg':
      return createDefaultAmneziawgInboundSettings();
    case 'tuic':
      return createDefaultTuicInboundSettings();
    case 'masque':
      return createDefaultMasqueInboundSettings();
    case 'cisco':
      return createDefaultCiscoInboundSettings();
    case 'openvpn':
      return createDefaultOpenVPNInboundSettings();
    default:
      return null;
  }
}
