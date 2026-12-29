import { BlobReader, Uint8ArrayReader, ZipWriter } from '@zip.js/zip.js';

import { fetchInboundClientLinks } from '@/hooks/useInboundLinks';

import { peerConfFileName } from './helpers';

// Built on the server, where an entry server's address and IPv6 variants are known.
export async function buildInboundPeerArchive(id: number, signal: AbortSignal) {
  const peers = await fetchInboundClientLinks(id);
  signal.throwIfAborted();
  // Pack small ZIP writes into buffers so a large export does not create hundreds
  // of thousands of separate browser Blob parts.
  const archiveChunks: BlobPart[] = [];
  const bufferSize = 1024 * 1024;
  let buffer = new Uint8Array(bufferSize);
  let written = 0;
  const writer = new WritableStream<Uint8Array>({
    write(chunk) {
      let offset = 0;
      while (offset < chunk.length) {
        const length = Math.min(chunk.length - offset, buffer.length - written);
        buffer.set(chunk.subarray(offset, offset + length), written);
        offset += length;
        written += length;
        if (written === buffer.length) {
          archiveChunks.push(buffer);
          buffer = new Uint8Array(bufferSize);
          written = 0;
        }
      }
    },
  });
  const zip = new ZipWriter(writer, { level: 0, useWebWorkers: false, zip64: true });
  const encoder = new TextEncoder();
  let configCount = 0;
  for (const [peerIndex, peer] of peers.entries()) {
    for (const [endpoint, config] of peer.configs.entries()) {
      if (!config.text) continue;
      signal.throwIfAborted();
      await zip.add(
        peerConfFileName(peerIndex, endpoint, peer.configs.length),
        new Uint8ArrayReader(encoder.encode(config.text)),
        { signal },
      );
      configCount++;
    }
  }
  const links = peers.flatMap((peer) => peer.links).filter(Boolean);
  if (!configCount && !links.length) throw new Error('Incomplete inbound peer export');
  if (links.length) {
    await zip.add('links.txt', new BlobReader(new Blob([links.join('\r\n')])), { signal });
  }
  signal.throwIfAborted();
  await zip.close();
  return new Blob([...archiveChunks, buffer.subarray(0, written)], { type: 'application/zip' });
}

export function saveInboundPeerArchive(blob: Blob, inboundID: number) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `inbound-${inboundID}-peers.zip`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}
