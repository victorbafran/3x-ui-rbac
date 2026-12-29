import { afterEach, expect, it, vi } from 'vitest';
import { BlobReader, TextWriter, ZipReader } from '@zip.js/zip.js';

import type { InboundClientLinks } from '@/generated/types';
import { fetchInboundClientLinks } from '@/hooks/useInboundLinks';
import { buildInboundPeerArchive } from '@/pages/inbounds/info/peerExport';

vi.mock('@/hooks/useInboundLinks', () => ({ fetchInboundClientLinks: vi.fn() }));

function peer(email: string, ...texts: string[]): InboundClientLinks {
  return {
    email,
    links: texts.map((_, i) => `wireguard://${email}@h${i}:51820`),
    configs: texts.map((text) => ({
      inboundId: 19,
      protocol: 'wireguard',
      email,
      address: '',
      port: 51820,
      family: '',
      endpoint: '',
      remark: '',
      text,
    })),
  };
}

afterEach(() => vi.mocked(fetchInboundClientLinks).mockReset());

it('archives every peer config by its place and address, and the links beside them', async () => {
  vi.mocked(fetchInboundClientLinks).mockResolvedValue([
    peer('alice', 'ALICE'),
    peer('bob', 'BOB-6', 'BOB-4'),
  ]);
  const archive = await buildInboundPeerArchive(19, new AbortController().signal);
  expect(fetchInboundClientLinks).toHaveBeenCalledWith(19);

  const zip = new ZipReader(new BlobReader(archive));
  const files = await Promise.all(
    (await zip.getEntries()).map(async (file) => {
      if (file.directory) throw new Error('Unexpected directory');
      return [file.filename, await file.getData(new TextWriter())];
    }),
  );
  await zip.close();
  expect(files).toEqual([
    ['peer-1.conf', 'ALICE'],
    ['peer-2-1.conf', 'BOB-6'],
    ['peer-2-2.conf', 'BOB-4'],
    [
      'links.txt',
      'wireguard://alice@h0:51820\r\nwireguard://bob@h0:51820\r\nwireguard://bob@h1:51820',
    ],
  ]);
});

it('offers no empty archive when the server gave no peer', async () => {
  vi.mocked(fetchInboundClientLinks).mockResolvedValue([]);
  await expect(buildInboundPeerArchive(19, new AbortController().signal)).rejects.toThrow(
    'Incomplete inbound peer export',
  );
});

it('stops when the window is closed before the peers arrive', async () => {
  const controller = new AbortController();
  vi.mocked(fetchInboundClientLinks).mockImplementation(async () => {
    controller.abort();
    return [peer('alice', 'ALICE')];
  });
  await expect(buildInboundPeerArchive(19, controller.signal)).rejects.toMatchObject({
    name: 'AbortError',
  });
});
