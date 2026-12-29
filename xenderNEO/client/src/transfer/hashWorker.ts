import { sha256 } from 'js-sha256';

interface HashBlobMsg {
  type: 'hash-blob';
  id: string;
  blob: Blob;
  chunkSize?: number;
}

self.onmessage = async (event: MessageEvent<HashBlobMsg>) => {
  const msg = event.data;
  if (!msg || msg.type !== 'hash-blob' || !msg.blob) return;

  const { id, blob } = msg;
  const chunkSize = msg.chunkSize || 4 * 1024 * 1024;
  const total = blob.size;

  try {
    const hasher = sha256.create();
    let offset = 0;
    while (offset < total) {
      const end = Math.min(offset + chunkSize, total);
      const sliceBuf = await blob.slice(offset, end).arrayBuffer();
      hasher.update(new Uint8Array(sliceBuf));
      offset = end;
      self.postMessage({
        type: 'progress',
        id,
        percent: total > 0 ? Math.min(100, Math.round((offset / total) * 100)) : 100,
      });
    }
    self.postMessage({ type: 'done', id, digest: hasher.hex().toLowerCase() });
  } catch (err) {
    self.postMessage({
      type: 'error',
      id,
      error: err instanceof Error ? err.message : 'Hash worker failed.',
    });
  }
};
