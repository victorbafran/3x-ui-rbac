import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ClientWireguardDevices from '@/pages/clients/ClientWireguardDevices';
import { renderWithProviders, resellerQueryClient } from './test-utils';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

function deviceState() {
  return {
    data: {
      limit: 2,
      inbounds: [
        {
          inboundId: 90,
          devices: [
            {
              id: 'primary',
              name: '',
              enable: true,
              privateKey: 'key',
              publicKey: 'pub',
              preSharedKey: '',
              allowedIPs: ['10.0.0.2/32'],
            },
            {
              id: 'phone',
              name: 'Phone',
              enable: false,
              privateKey: 'key2',
              publicKey: 'pub2',
              preSharedKey: '',
              allowedIPs: ['10.0.0.3/32'],
            },
          ],
        },
      ],
    },
    loading: false,
    error: null,
    pending: false,
    mutationError: null,
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    setLimit: vi.fn(),
  };
}

function row(deviceId?: string, deviceName?: string) {
  return {
    inbound: { id: 90, tag: 'WG', remark: '' },
    config: {
      inboundId: 90,
      protocol: 'wireguard',
      email: 'alexander',
      deviceId,
      deviceName,
      disabled: deviceId !== undefined,
      address: '',
      port: 51820,
      family: '',
      endpoint: deviceName ?? '',
      remark: '',
      text: '[Interface]',
    },
    fileName: 'alexander.conf',
  };
}

async function showDevices(state = deviceState(), ...permissions: string[]) {
  renderWithProviders(
    <ClientWireguardDevices
      state={state}
      subLink=""
      clientEmail="alexander"
      configs={[row(), row('phone', 'Phone')]}
    />,
    permissions.length > 0 ? { queryClient: resellerQueryClient(...permissions) } : undefined,
  );
  await screen.findByRole('button', { name: 'Phone copy' });
}

describe('WireGuard device rows', () => {
  it('allows reenabling an additional device from its row menu', async () => {
    const state = deviceState();
    await showDevices(state);
    fireEvent.click(await screen.findByRole('button', { name: 'Phone more' }));
    fireEvent.click(
      await screen.findByRole('menuitem', { name: 'pages.clients.wgDevices.enabled' }),
    );
    expect(state.update).toHaveBeenCalledWith('phone', { enable: true });
  });

  it('keeps the limit editor out of the card and disables connections for disabled devices', async () => {
    await showDevices();
    expect(screen.queryByRole('spinbutton')).toBeNull();
    const add = await screen.findByRole('button', { name: /pages.clients.wgDevices.add/ });
    expect(add.hasAttribute('disabled')).toBe(true);
    expect(
      screen
        .getByRole('button', { name: 'pages.clients.wgDevices.primary copy' })
        .hasAttribute('disabled'),
    ).toBe(false);
    expect(screen.getByRole('button', { name: 'Phone copy' }).hasAttribute('disabled')).toBe(true);
  });

  it('creates a named device through the platform prompt dialog', async () => {
    const state = deviceState();
    state.data.limit = 3;
    await showDevices(state);
    fireEvent.click(await screen.findByRole('button', { name: /pages.clients.wgDevices.add/ }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'pages.clients.wgDevices.name' }), {
      target: { value: 'Laptop' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'confirm' }));
    expect(state.create).toHaveBeenCalledWith('Laptop');
  });

  it('lets a reseller who may not edit clients read the devices but not change them', async () => {
    await showDevices(deviceState(), 'clients.viewLinks');
    expect(screen.queryByRole('button', { name: /pages.clients.wgDevices.add/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Phone more' })).toBeNull();
  });
});
