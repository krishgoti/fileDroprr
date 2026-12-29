import test from 'node:test';
import assert from 'node:assert/strict';
import { samplePeerStats } from '../src/transfer/webrtcStats.ts';

function fakePc(localType: string, remoteType: string, rttSec: number, bytesSent: number) {
  const map = new Map<string, Record<string, unknown>>([
    ['lc1', { id: 'lc1', type: 'local-candidate', candidateType: localType, address: '203.0.113.55', ip: '203.0.113.55' }],
    ['rc1', { id: 'rc1', type: 'remote-candidate', candidateType: remoteType, address: '198.51.100.88', ip: '198.51.100.88' }],
    ['cp1', { id: 'cp1', type: 'candidate-pair', state: 'succeeded', selected: true, nominated: true, localCandidateId: 'lc1', remoteCandidateId: 'rc1', currentRoundTripTime: rttSec, bytesSent, bytesReceived: 0 }],
  ]);
  return { getStats: async () => map } as unknown as RTCPeerConnection;
}

test('samplePeerStats classifies direct-lan, direct-nat, and turn-relay without leaking raw IPs', async () => {
  const lan = await samplePeerStats(fakePc('host', 'host', 0.004, 1024));
  assert.ok(lan);
  assert.equal(lan.connectionRoute, 'direct-lan');
  assert.equal(lan.connectionLabel, 'Direct LAN');
  assert.equal(lan.rttMs, 4);
  assert.equal(JSON.stringify(lan).includes('203.0.113.55'), false);
  assert.equal(JSON.stringify(lan).includes('198.51.100.88'), false);

  const nat = await samplePeerStats(fakePc('srflx', 'host', 0.042, 2048));
  assert.ok(nat);
  assert.equal(nat.connectionRoute, 'direct-nat');
  assert.equal(nat.connectionLabel, 'Direct P2P');

  const relay = await samplePeerStats(fakePc('relay', 'srflx', 0.11, 4096));
  assert.ok(relay);
  assert.equal(relay.connectionRoute, 'turn-relay');
  assert.equal(relay.connectionLabel, 'TURN Relay');
  assert.equal(relay.rttMs, 110);
});
