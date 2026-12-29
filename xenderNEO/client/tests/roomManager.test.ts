import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomReceiverRegistry } from '../src/transfer/roomManager.ts';

test('RoomReceiverRegistry enforces concurrency limits and independent receiver progress', () => {
  const reg = new RoomReceiverRegistry(2);
  reg.addPending({ receiverId: 'rx-1', name: 'iPhone', totalBytes: 1000 });
  reg.addPending({ receiverId: 'rx-2', name: 'Android', totalBytes: 1000 });
  reg.addPending({ receiverId: 'rx-3', name: 'MacBook', totalBytes: 1000 });

  assert.equal(reg.canApproveMore(), true);
  reg.updateStatus('rx-1', 'TRANSFERRING');
  reg.updateProgress('rx-1', 500, 1000, 1024);
  assert.equal(reg.canApproveMore(), true);

  reg.updateStatus('rx-2', 'CONNECTING');
  assert.equal(reg.countActiveTransfers(), 2);
  assert.equal(reg.canApproveMore(), false); // 3rd waits until a slot frees up

  // Cancel rx-1 independently -> rx-2 unaffected, slot opens!
  reg.cancelReceiver('rx-1');
  const snap = reg.snapshot();
  assert.equal(snap.find((r) => r.receiverId === 'rx-1')?.status, 'CANCELLED');
  assert.equal(snap.find((r) => r.receiverId === 'rx-2')?.status, 'CONNECTING');
  assert.equal(reg.canApproveMore(), true);

  // Progress update on rx-2 doesn't disturb rx-1
  reg.updateProgress('rx-2', 750, 1000, 2048);
  assert.equal(reg.snapshot().find((r) => r.receiverId === 'rx-2')?.percent, 75);
  assert.equal(reg.snapshot().find((r) => r.receiverId === 'rx-1')?.percent, 50);

  reg.disposeAll();
  assert.equal(reg.snapshot().length, 0);
});
