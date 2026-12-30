import type { AdminMe } from '@/generated/zod';

// Every permission the panel knows (authz.AllPermissions). Without a valid /admins/me
// every can() is false and a gated control is reported as a missing button.
const ALL_PERMISSIONS = [
  'sections.inbounds',
  'sections.clients',
  'sections.groups',
  'sections.hosts',
  'sections.nodes',
  'sections.outbounds',
  'sections.routing',
  'sections.xray',
  'sections.settings',
  'sections.admins',
  'clients.create',
  'clients.edit',
  'clients.delete',
  'clients.resetTraffic',
  'clients.unlimitedData',
  'clients.unlimitedExpiry',
  'clients.viewLinks',
  'inbounds.create',
  'inbounds.edit',
  'inbounds.delete',
  'inbounds.resetTraffic',
];

export const TEST_ADMIN_ME: AdminMe = {
  id: 1,
  username: 'test-admin',
  role: 'super_admin',
  permissions: Object.fromEntries(ALL_PERMISSIONS.map((key) => [key, true])),
  clientCount: 0,
  expireAt: 0,
  trafficQuota: 0,
  usedUp: 0,
  usedDown: 0,
  usersLimit: 0,
};
