export const keys = {
  sponsors: () => ['sponsors'] as const,
  server: {
    status: () => ['server', 'status'] as const,
    networkInterfaces: () => ['server', 'networkInterfaces'] as const,
    fail2banStatus: () => ['server', 'fail2banStatus'] as const,
    standby: () => ['server', 'standby'] as const,
    certCovers: (certFile: string, names: string[]) =>
      ['server', 'certCovers', certFile, names] as const,
  },
  clones: {
    root: () => ['clones'] as const,
    list: () => ['clones', 'list'] as const,
  },
  nodes: {
    root: () => ['nodes'] as const,
    list: () => ['nodes', 'list'] as const,
    overview: () => ['nodes', 'overview'] as const,
    routing: () => ['nodes', 'routing'] as const,
  },
  relays: {
    root: () => ['relays'] as const,
    list: () => ['relays', 'list'] as const,
    options: () => ['relays', 'options'] as const,
    fronts: () => ['relays', 'fronts'] as const,
    arvan: {
      root: () => ['relays', 'arvan'] as const,
      key: () => ['relays', 'arvan', 'key'] as const,
      front: (relayId: number) => ['relays', 'arvan', 'front', relayId] as const,
      catalog: (zone: string) => ['relays', 'arvan', 'catalog', zone] as const,
      servers: () => ['relays', 'arvan', 'servers'] as const,
      domains: () => ['relays', 'arvan', 'domains'] as const,
      create: () => ['relays', 'arvan', 'create'] as const,
    },
    psiphon: {
      root: () => ['relays', 'psiphon'] as const,
      state: () => ['relays', 'psiphon', 'state'] as const,
      inbounds: () => ['relays', 'psiphon', 'inbounds'] as const,
    },
  },
  admins: {
    root: () => ['admins'] as const,
    me: () => ['admins', 'me'] as const,
    list: () => ['admins', 'list'] as const,
    catalog: () => ['admins', 'catalog'] as const,
  },
  hosts: {
    root: () => ['hosts'] as const,
    list: () => ['hosts', 'list'] as const,
    raw: () => ['hosts', 'raw'] as const,
    byInbound: (inboundId: number) => ['hosts', 'byInbound', inboundId] as const,
    tags: () => ['hosts', 'tags'] as const,
  },
  subBalancers: {
    root: () => ['sub-balancers'] as const,
    list: () => ['sub-balancers', 'list'] as const,
  },
  settings: {
    root: () => ['settings'] as const,
    all: () => ['settings', 'all'] as const,
    defaults: () => ['settings', 'defaults'] as const,
    factoryDefaults: () => ['settings', 'factoryDefaults'] as const,
  },
  inbounds: {
    root: () => ['inbounds'] as const,
    slim: () => ['inbounds', 'slim'] as const,
    summary: () => ['inbounds', 'summary'] as const,
    badges: () => ['inbounds', 'badge'] as const,
    badgeCategory: (id: number, category: string) => ['inbounds', 'badge', id, category] as const,
    badge: (id: number, category: string, page: number, revision: string) =>
      ['inbounds', 'badge', id, category, page, revision] as const,
    options: () => ['inbounds', 'options'] as const,
    links: (inboundId: number) => ['inbounds', 'links', inboundId] as const,
    amneziawgKernelReadiness: () => ['inbounds', 'amneziawgKernelReadiness'] as const,
  },
  // Outside the inbounds root and keyed by the inbound's own fields: an edit of the inbound
  // asks again, an unrelated inbound broadcast does not redraw CIDR Host addresses.
  mixedLinks: {
    byInbound: (id: number, revision: string) => ['mixedLinks', id, revision] as const,
  },
  clients: {
    root: () => ['clients'] as const,
    subLinks: (selection: { email: string; id: number }[]) =>
      ['clients', 'subLinks', selection] as const,
    list: (params: unknown) => ['clients', 'list', params] as const,
    all: () => ['clients', 'all'] as const,
    userSuggestions: (search: string | null) => ['clients', 'userSuggestions', search] as const,
    onlines: () => ['clients', 'onlines'] as const,
    onlinesByGuid: () => ['clients', 'onlinesByGuid'] as const,
    activeInbounds: () => ['clients', 'activeInbounds'] as const,
    lastOnline: () => ['clients', 'lastOnline'] as const,
    groups: () => ['clients', 'groups'] as const,
    tunnelConfigs: (clientId: number) => ['clients', 'tunnelConfigs', clientId] as const,
    usageHistory: (email: string) => ['clients', 'usageHistory', email] as const,
  },
  xray: {
    root: () => ['xray'] as const,
    config: () => ['xray', 'config'] as const,
    outboundsTraffic: () => ['xray', 'outboundsTraffic'] as const,
    openvpnStatus: () => ['xray', 'openvpnStatus'] as const,
    masterRouting: () => ['xray', 'masterRouting'] as const,
    geodata: {
      root: () => ['xray', 'geodata'] as const,
      files: () => ['xray', 'geodata', 'files'] as const,
      categories: (file: string, query: string) =>
        ['xray', 'geodata', 'categories', file, query] as const,
      entries: (file: string, code: string, query: string, offset: number, limit: number) =>
        ['xray', 'geodata', 'entries', file, code, query, offset, limit] as const,
    },
  },
} as const;
