package com.xenderneo;

import com.xenderneo.config.AppProperties;
import com.xenderneo.service.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.*;
import org.springframework.test.context.ActiveProfiles;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class BackendSecurityAndReliabilityTest {
    @Autowired TestRestTemplate rest;
    @Autowired SessionService sessions;
    @Autowired RoomManagementService rooms;
    @Autowired TurboStreamService turbo;
    @Autowired PresenceService presence;
    @Autowired RateLimiterService rateLimiter;

    private String authDevice(String deviceId) {
        ResponseEntity<Map> res = rest.postForEntity("/api/devices/auth", Map.of(
                "deviceId", deviceId, "name", "Dev-" + deviceId, "deviceType", "desktop", "platform", "Test"
        ), Map.class);
        assertEquals(HttpStatus.OK, res.getStatusCode());
        return (String) res.getBody().get("token");
    }

    private HttpHeaders tokenHeaders(String token) {
        HttpHeaders h = new HttpHeaders();
        h.set("X-Device-Token", token);
        return h;
    }

    @Test
    void metadataEndpointsRejectUnauthorizedCrossDeviceAccessAndDeletion() {
        String aliceToken = authDevice("sec-alice");
        String bobToken = authDevice("sec-bob");

        // Impersonation attempt on /api/devices/auth must be blocked (403)
        assertEquals(HttpStatus.FORBIDDEN, rest.postForEntity("/api/devices/auth", Map.of("deviceId", "sec-alice"), Map.class).getStatusCode());

        // Missing token -> 401
        assertEquals(HttpStatus.UNAUTHORIZED, rest.getForEntity("/api/transfers?deviceId=sec-alice", Map.class).getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED, rest.exchange("/api/transfers?deviceId=sec-alice", HttpMethod.DELETE, HttpEntity.EMPTY, Map.class).getStatusCode());

        // Alice saves her own transfer
        Map<String, Object> body = Map.of(
                "id", "tx-alice-1", "name", "private.pdf", "size", 1024, "direction", "received",
                "deviceId", "sec-alice", "status", "completed", "verified", true
        );
        assertEquals(HttpStatus.OK, rest.exchange("/api/transfers", HttpMethod.POST, new HttpEntity<>(body, tokenHeaders(aliceToken)), Map.class).getStatusCode());

        // Bob tries to read / delete Alice's transfers, trusted devices, events, stats -> 403
        HttpEntity<Void> bobAuth = new HttpEntity<>(tokenHeaders(bobToken));
        assertEquals(HttpStatus.FORBIDDEN, rest.exchange("/api/transfers?deviceId=sec-alice", HttpMethod.GET, bobAuth, Map.class).getStatusCode());
        assertEquals(HttpStatus.FORBIDDEN, rest.exchange("/api/transfers?deviceId=sec-alice", HttpMethod.DELETE, bobAuth, Map.class).getStatusCode());
        assertEquals(HttpStatus.FORBIDDEN, rest.exchange("/api/trusted-devices?ownerDeviceId=sec-alice", HttpMethod.GET, bobAuth, Map.class).getStatusCode());
        assertEquals(HttpStatus.FORBIDDEN, rest.exchange("/api/security-events?deviceId=sec-alice", HttpMethod.GET, bobAuth, Map.class).getStatusCode());
        assertEquals(HttpStatus.FORBIDDEN, rest.exchange("/api/stats?deviceId=sec-alice", HttpMethod.GET, bobAuth, Map.class).getStatusCode());

        // Alice's transfer is still intact and accessible by Alice
        ResponseEntity<List> aliceList = rest.exchange("/api/transfers?deviceId=sec-alice", HttpMethod.GET, new HttpEntity<>(tokenHeaders(aliceToken)), List.class);
        assertEquals(1, aliceList.getBody().size());
    }

    @Test
    void turboEnforcesFileMembershipRolesAndExactByteCounts() throws Exception {
        var created = sessions.createSession("sock-s-turbo", null, List.of(
                Map.of("id", "decl-1", "name", "data.bin", "size", 100, "type", "application/octet-stream")
        ), "send");
        assertTrue(created.ok());
        var s = created.data();

        // Undeclared fileId -> 404
        HttpHeaders senderH = new HttpHeaders();
        senderH.set("X-Turbo-Token", s.senderTurboToken);
        HttpHeaders recvH = new HttpHeaders();
        recvH.set("X-Turbo-Token", s.receiverTurboToken);

        assertEquals(HttpStatus.NOT_FOUND, rest.exchange(
                "/api/turbo/" + s.code + "/undeclared-id", HttpMethod.GET, new HttpEntity<>(recvH), Map.class).getStatusCode());

        // Wrong token -> 403
        assertEquals(HttpStatus.FORBIDDEN, rest.exchange(
                "/api/turbo/" + s.code + "/decl-1?token=bad-token", HttpMethod.GET, HttpEntity.EMPTY, Map.class).getStatusCode());

        // Cross-role: receiver token CANNOT PUT (upload); sender token CANNOT GET (download)!
        assertEquals(HttpStatus.FORBIDDEN, rest.exchange(
                "/api/turbo/" + s.code + "/decl-1", HttpMethod.PUT, new HttpEntity<>(new byte[100], recvH), Map.class).getStatusCode());
        assertEquals(HttpStatus.FORBIDDEN, rest.exchange(
                "/api/turbo/" + s.code + "/decl-1", HttpMethod.GET, new HttpEntity<>(senderH), Map.class).getStatusCode());

        // Upload larger than declared size -> 400
        assertEquals(HttpStatus.BAD_REQUEST, rest.exchange(
                "/api/turbo/" + s.code + "/decl-1", HttpMethod.PUT, new HttpEntity<>(new byte[150], senderH), Map.class).getStatusCode());

        // Upload smaller than declared size -> 400
        assertEquals(HttpStatus.BAD_REQUEST, rest.exchange(
                "/api/turbo/" + s.code + "/decl-1", HttpMethod.PUT, new HttpEntity<>(new byte[50], senderH), Map.class).getStatusCode());

        // Valid end-to-end HTTP PUT + GET streaming round-trip must return 200 with exact bytes
        byte[] payload = new byte[100];
        for (int i = 0; i < payload.length; i++) payload[i] = (byte) (i * 3 + 1);
        ExecutorService exec = Executors.newFixedThreadPool(2);
        try {
            Future<ResponseEntity<byte[]>> dlFut = exec.submit(() -> rest.exchange(
                    "/api/turbo/" + s.code + "/decl-1", HttpMethod.GET, new HttpEntity<>(recvH), byte[].class));
            Thread.sleep(100);
            Future<ResponseEntity<Map>> upFut = exec.submit(() -> rest.exchange(
                    "/api/turbo/" + s.code + "/decl-1", HttpMethod.PUT, new HttpEntity<>(payload, senderH), Map.class));
            ResponseEntity<Map> upRes = upFut.get(5, TimeUnit.SECONDS);
            ResponseEntity<byte[]> dlRes = dlFut.get(5, TimeUnit.SECONDS);
            assertEquals(HttpStatus.OK, upRes.getStatusCode());
            assertEquals(HttpStatus.OK, dlRes.getStatusCode());
            assertArrayEquals(payload, dlRes.getBody());
        } finally {
            exec.shutdownNow();
        }

        // Expired session -> 404
        sessions.destroySession(s.code, "expired");
        assertEquals(HttpStatus.NOT_FOUND, rest.exchange(
                "/api/turbo/" + s.code + "/decl-1", HttpMethod.GET, new HttpEntity<>(recvH), Map.class).getStatusCode());
    }

    @Test
    void turboStreamRejectsDuplicateUploadDownloadDetectsMismatchAndCleansUp() throws Exception {
        var pipe = turbo.getOrCreate("ZZ99XX", "f-dup", "f.bin", "application/octet-stream", 64);
        ExecutorService exec = Executors.newFixedThreadPool(4);
        try {
            // Valid download attaches
            Future<Long> dl1 = exec.submit(() -> turbo.pumpDownload(pipe, new ByteArrayOutputStream(), null));
            Thread.sleep(50);
            // Duplicate download rejected safely
            assertThrows(TurboStreamService.StreamConflictException.class,
                    () -> turbo.pumpDownload(pipe, new ByteArrayOutputStream(), null));

            // Upload valid exact 64 bytes
            Future<Long> up1 = exec.submit(() -> turbo.pumpUpload(pipe, new ByteArrayInputStream(new byte[64]), null));
            assertEquals(64L, up1.get(5, TimeUnit.SECONDS));
            assertEquals(64L, dl1.get(5, TimeUnit.SECONDS));
            assertEquals(0, turbo.countActivePipes()); // cleaned up!

            // Duplicate upload rejected on active pipe
            var pipe2 = turbo.getOrCreate("ZZ99XY", "f-updup", "f.bin", "application/octet-stream", 16);
            Future<Long> dl2 = exec.submit(() -> turbo.pumpDownload(pipe2, new ByteArrayOutputStream(), null));
            pipe2.uploadClaimed.set(true);
            assertThrows(TurboStreamService.StreamConflictException.class,
                    () -> turbo.pumpUpload(pipe2, new ByteArrayInputStream(new byte[16]), null));
            pipe2.fail(TurboStreamService.StreamState.CANCELLED, "test cleanup");
            assertThrows(ExecutionException.class, () -> dl2.get(3, TimeUnit.SECONDS));
            assertEquals(0, turbo.countActivePipes());
        } finally {
            exec.shutdownNow();
        }
    }

    @Test
    void concurrentJoinsAllowOnlyOneReceiverAndRespectRoomCapacity() throws Exception {
        // 1. Two receivers race to join the same 1-to-1 session
        var created = sessions.createSession("race-sender", null, List.of(Map.of("id", "rf", "name", "a.bin", "size", 10)), "send");
        String code = created.data().code;
        ExecutorService exec = Executors.newFixedThreadPool(8);
        try {
            CountDownLatch gate = new CountDownLatch(1);
            AtomicInteger wins = new AtomicInteger();
            List<Future<?>> futs = new ArrayList<>();
            for (int i = 0; i < 6; i++) {
                final String sid = "race-rx-" + i;
                futs.add(exec.submit(() -> {
                    gate.await();
                    if (sessions.joinSession(sid, null, code).ok()) wins.incrementAndGet();
                    return null;
                }));
            }
            gate.countDown();
            for (var f : futs) f.get(5, TimeUnit.SECONDS);
            assertEquals(1, wins.get(), "Exactly ONE receiver may win 1-to-1 session join race!");
            sessions.destroySession(code, "done");

            // 2. Six receivers race to join room with maxReceivers=2
            var roomRes = rooms.createRoom("race-room-host", null, List.of(Map.of("id", "rf2", "name", "b.bin", "size", 10)), 2, true);
            String rCode = roomRes.data().code;
            CountDownLatch gate2 = new CountDownLatch(1);
            AtomicInteger roomWins = new AtomicInteger();
            List<Future<?>> rFuts = new ArrayList<>();
            for (int i = 0; i < 6; i++) {
                final String sid = "race-rrx-" + i;
                rFuts.add(exec.submit(() -> {
                    gate2.await();
                    if (rooms.joinRoom(sid, null, rCode).ok()) roomWins.incrementAndGet();
                    return null;
                }));
            }
            gate2.countDown();
            for (var f : rFuts) f.get(5, TimeUnit.SECONDS);
            assertEquals(2, roomWins.get(), "Room capacity=2 must hold strictly under concurrency!");
            rooms.leaveOrDisconnect("race-room-host");
        } finally {
            exec.shutdownNow();
        }
    }

    @Test
    void aggregateFileSizeOverflowAndDuplicateFileIdsAreRejected() {
        var overflow = sessions.createSession("ov-s", null, List.of(
                Map.of("id", "o1", "name", "a.bin", "size", Long.MAX_VALUE),
                Map.of("id", "o2", "name", "b.bin", "size", 10)
        ), "send");
        assertFalse(overflow.ok());

        var dupId = sessions.createSession("dup-s", null, List.of(
                Map.of("id", "same", "name", "a.bin", "size", 10),
                Map.of("id", "same", "name", "b.bin", "size", 10)
        ), "send");
        assertFalse(dupId.ok());
        assertTrue(dupId.error().toLowerCase().contains("duplicate"));
    }

    @Test
    void httpSignalingRequiresValidCredentialAndRateLimitsExcessiveOpens() {
        ResponseEntity<Map> opened = rest.postForEntity("/api/signal/open", Map.of(), Map.class);
        assertEquals(HttpStatus.OK, opened.getStatusCode());
        String clientId = (String) opened.getBody().get("clientId");
        String token = (String) opened.getBody().get("token");
        assertNotNull(clientId);
        assertNotNull(token);

        // Poll / send / close without credential -> 401
        assertEquals(HttpStatus.UNAUTHORIZED, rest.getForEntity("/api/signal/poll?clientId=" + clientId, Map.class).getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED, rest.postForEntity("/api/signal/send", Map.of("clientId", clientId, "type", "ping"), Map.class).getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED, rest.postForEntity("/api/signal/close", Map.of("clientId", clientId), Map.class).getStatusCode());

        // Close with valid credential -> 200 and removed
        HttpHeaders sigH = new HttpHeaders();
        sigH.set("X-Signal-Token", token);
        assertEquals(HttpStatus.OK, rest.exchange("/api/signal/close", HttpMethod.POST, new HttpEntity<>(Map.of("clientId", clientId), sigH), Map.class).getStatusCode());
        assertFalse(presence.isHttpClient(clientId));

        // Rate limiting enforces cap on excessive /open calls
        boolean hit429 = false;
        for (int i = 0; i < 30; i++) {
            ResponseEntity<Map> r = rest.postForEntity("/api/signal/open", Map.of(), Map.class);
            if (r.getStatusCode() == HttpStatus.TOO_MANY_REQUESTS) {
                hit429 = true;
                break;
            }
            if (r.getStatusCode() == HttpStatus.OK && r.getBody() != null) {
                presence.removePeer((String) r.getBody().get("clientId"));
            }
        }
        assertTrue(hit429, "Excessive /api/signal/open calls must be rate limited (429)");
        rateLimiter.clearSubject("ip:127.0.0.1");
    }

    @Test
    void rateLimiterEvictsExpiredBuckets() {
        RateLimiterService rl = new RateLimiterService();
        assertTrue(rl.allow("test-ip-1", "act", 5, 5));
        assertTrue(rl.activeBucketCount() >= 1);
        int removed = rl.evictExpired(System.currentTimeMillis() + 100);
        assertTrue(removed >= 1);
        assertEquals(0, rl.activeBucketCount());
    }
}
