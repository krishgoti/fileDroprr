export type WriterMode = 'opfs' | 'memory';

export interface ReceiveStreamWriter {
  readonly mode: WriterMode;
  writeAt(offset: number, chunk: Uint8Array): Promise<void>;
  append(chunk: Uint8Array): Promise<void>;
  finalize(): Promise<{ blob: Blob; bytesWritten: number; cleanup: () => Promise<void> }>;
  abort(): Promise<void>;
  getBytesWritten(): number;
}

export async function estimateAvailableStorageBytes(): Promise<number | null> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.quota === 'number' && typeof est.usage === 'number') {
        return Math.max(0, est.quota - est.usage);
      }
    }
  } catch { /* ignore */ }
  return null;
}

async function tryCreateOpfsWriter(
  fileId: string,
  mimeType: string,
  expectedSize: number,
): Promise<ReceiveStreamWriter | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return null;
    const avail = await estimateAvailableStorageBytes();
    // Leave 64 MB safety headroom so browser origin storage isn't exhausted
    if (avail !== null && expectedSize > 0 && avail < expectedSize + 64 * 1024 * 1024) {
      return null;
    }

    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('xender-neo-tmp', { create: true });
    const safeTempName = `${fileId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)}.part`;
    const handle = await dir.getFileHandle(safeTempName, { create: true });
    if (typeof handle.createWritable !== 'function') return null;

    const writable = await handle.createWritable({ keepExistingData: false });
    let bytesWritten = 0;
    let sequentialOffset = 0;
    let closed = false;
    // Serialize async writable operations to preserve exact byte offsets under concurrent events
    let writeChain: Promise<void> = Promise.resolve();

    const cleanup = async () => {
      try { await dir.removeEntry(safeTempName); } catch { /* ignore */ }
    };

    const runSerialized = (fn: () => Promise<void>) => {
      writeChain = writeChain.then(fn);
      return writeChain;
    };

    return {
      mode: 'opfs',
      writeAt(offset: number, chunk: Uint8Array) {
        const copy = chunk.slice();
        return runSerialized(async () => {
          if (closed) return;
          await writable.write({ type: 'write', position: offset, data: copy });
          bytesWritten += copy.byteLength;
          sequentialOffset = Math.max(sequentialOffset, offset + copy.byteLength);
        });
      },
      append(chunk: Uint8Array) {
        const copy = chunk.slice();
        return runSerialized(async () => {
          if (closed) return;
          await writable.write({ type: 'write', position: sequentialOffset, data: copy });
          sequentialOffset += copy.byteLength;
          bytesWritten += copy.byteLength;
        });
      },
      async finalize() {
        await writeChain;
        if (!closed) {
          closed = true;
          await writable.close();
        }
        const rawFile = await handle.getFile();
        // Wrap as typed File/Blob without loading contents into JS RAM
        const blob = mimeType && rawFile.type !== mimeType
          ? new Blob([rawFile], { type: mimeType })
          : rawFile;
        return { blob, bytesWritten, cleanup };
      },
      async abort() {
        await writeChain.catch(() => {});
        if (!closed) {
          closed = true;
          try { await writable.abort(); } catch { /* ignore */ }
        }
        await cleanup();
      },
      getBytesWritten: () => bytesWritten,
    };
  } catch {
    return null;
  }
}

function createMemoryWriter(mimeType: string): ReceiveStreamWriter {
  const indexedChunks: Array<{ offset: number; data: Uint8Array }> = [];
  const seenOffsets = new Set<number>();
  const sequentialChunks: Uint8Array[] = [];
  let hasRandomWrite = false;
  let bytesWritten = 0;

  return {
    mode: 'memory',
    async writeAt(offset: number, chunk: Uint8Array) {
      hasRandomWrite = true;
      if (seenOffsets.has(offset)) return;
      seenOffsets.add(offset);
      indexedChunks.push({ offset, data: chunk.slice() });
      bytesWritten += chunk.byteLength;
    },
    async append(chunk: Uint8Array) {
      sequentialChunks.push(chunk.slice());
      bytesWritten += chunk.byteLength;
    },
    async finalize() {
      const parts = hasRandomWrite
        ? indexedChunks.sort((a, b) => a.offset - b.offset).map((entry) => entry.data)
        : sequentialChunks;
      const blob = new Blob(parts as BlobPart[], { type: mimeType || 'application/octet-stream' });
      indexedChunks.length = 0;
      seenOffsets.clear();
      sequentialChunks.length = 0;
      return { blob, bytesWritten, cleanup: async () => {} };
    },
    async abort() {
      indexedChunks.length = 0;
      seenOffsets.clear();
      sequentialChunks.length = 0;
      bytesWritten = 0;
    },
    getBytesWritten: () => bytesWritten,
  };
}

/**
 * Memory-safe indexed receiver writer:
 * - Prefers OPFS random-access disk streaming (keeps JS heap near zero even for 1–2 GB videos).
 * - Falls back cleanly to a chunk-indexed in-memory assembler when OPFS isn't available
 *   or storage quota is insufficient (e.g., restricted private mode).
 */
export interface IndexedMemoryWriter extends ReceiveStreamWriter {
  writeChunk(chunkIndex: number, payload: Uint8Array, chunkSize: number): Promise<void>;
}

export async function createIndexedReceiveWriter(
  fileId: string,
  mimeType: string,
  expectedSize: number,
  preferOpfs = true,
): Promise<IndexedMemoryWriter> {
  if (preferOpfs) {
    const opfs = await tryCreateOpfsWriter(fileId, mimeType, expectedSize);
    if (opfs) {
      const writtenIndices = new Set<number>();
      return {
        ...opfs,
        writeChunk(chunkIndex: number, payload: Uint8Array, chunkSize: number) {
          if (writtenIndices.has(chunkIndex)) return Promise.resolve();
          writtenIndices.add(chunkIndex);
          return opfs.writeAt(chunkIndex * chunkSize, payload);
        },
      };
    }
  }

  const slotChunks: Array<Uint8Array | undefined> = [];
  let bytesWritten = 0;
  return {
    mode: 'memory',
    async writeChunk(chunkIndex: number, payload: Uint8Array, _chunkSize: number) {
      if (slotChunks[chunkIndex] !== undefined) return;
      slotChunks[chunkIndex] = payload.slice();
      bytesWritten += payload.byteLength;
    },
    async writeAt(_offset: number, chunk: Uint8Array) {
      slotChunks.push(chunk.slice());
      bytesWritten += chunk.byteLength;
    },
    async append(chunk: Uint8Array) {
      slotChunks.push(chunk.slice());
      bytesWritten += chunk.byteLength;
    },
    async finalize() {
      const compact = slotChunks.filter((c): c is Uint8Array => c !== undefined);
      const blob = new Blob(compact as BlobPart[], { type: mimeType || 'application/octet-stream' });
      slotChunks.length = 0;
      return { blob, bytesWritten, cleanup: async () => {} };
    },
    async abort() {
      slotChunks.length = 0;
      bytesWritten = 0;
    },
    getBytesWritten: () => bytesWritten,
  };
}

export async function createSequentialReceiveWriter(
  fileId: string,
  mimeType: string,
  expectedSize: number,
  preferOpfs = true,
): Promise<ReceiveStreamWriter> {
  if (preferOpfs) {
    const opfs = await tryCreateOpfsWriter(fileId, mimeType, expectedSize);
    if (opfs) return opfs;
  }
  return createMemoryWriter(mimeType);
}
