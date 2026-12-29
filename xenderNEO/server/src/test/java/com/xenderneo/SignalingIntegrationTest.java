package com.xenderneo;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.*;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import java.net.URI;
import java.util.*;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class SignalingIntegrationTest {
    @LocalServerPort int port;
    @Autowired TestRestTemplate rest;
    @Autowired ObjectMapper mapper;

    private static final class TestWsClient {
        final WebSocketSession session;
        final BlockingQueue<JsonNode> messages;
        final ObjectMapper mapper;

        TestWsClient(WebSocketSession session, BlockingQueue<JsonNode> messages, ObjectMapper mapper) {
            this.session = session;
            this.messages = messages;
            this.mapper = mapper;
        }

        JsonNode call(String type, Map<String, Object> payload) throws Exception {
            String reqId = UUID.randomUUID().toString();
            Map<String, Object> env = new HashMap<>();
            env.put("type", type);
            env.put("requestId", reqId);
            if (payload != null) env.put("payload", payload);
            session.sendMessage(new TextMessage(mapper.writeValueAsString(env)));

            long deadline = System.currentTimeMillis() + 5000;
            List<JsonNode> deferred = new ArrayList<>();
            try {
                while (System.currentTimeMillis() < deadline) {
                    JsonNode msg = messages.poll(400, TimeUnit.MILLISECONDS);
                    if (msg == null) continue;
                    if ("ack".equals(msg.path("type").asText()) && reqId.equals(msg.path("requestId").asText())) return msg;
                    deferred.add(msg);
                }
                fail("Timed out waiting for ack of " + type);
                return null;
            } finally {
                messages.addAll(deferred);
            }
        }

        void emit(String type, Map<String, Object> payload) throws Exception {
            Map<String, Object> env = new HashMap<>();
            env.put("type", type);
            if (payload != null) env.put("payload", payload);
            session.sendMessage(new TextMessage(mapper.writeValueAsString(env)));
        }

        JsonNode waitForEvent(String eventType, long timeoutMs) throws Exception {
            long deadline = System.currentTimeMillis() + timeoutMs;
            List<JsonNode> deferred = new ArrayList<>();
            try {
                while (System.currentTimeMillis() < deadline) {
                    JsonNode msg = messages.poll(200, TimeUnit.MILLISECONDS);
                    if (msg == null) continue;
                    if (eventType.equals(msg.path("type").asText())) return msg;
                    deferred.add(msg);
                }
                return null;
            } finally {
                messages.addAll(deferred);
            }
        }

        void close() throws Exception { if (session.isOpen()) session.close(); }
    }

    private TestWsClient connectWs() throws Exception {
        BlockingQueue<JsonNode> queue = new LinkedBlockingQueue<>();
        WebSocketSession session = new StandardWebSocketClient().execute(new TextWebSocketHandler() {
            @Override
            protected void handleTextMessage(WebSocketSession s, TextMessage message) throws Exception {
                queue.add(mapper.readTree(message.getPayload()));
            }
        }, URI.create("ws://localhost:" + port + "/ws/signaling").toString()).get(5, TimeUnit.SECONDS);
        return new TestWsClient(session, queue, mapper);
    }

    @Test
    void healthCorsAndMetadataEndpointsWork() {
        ResponseEntity<Map> health = rest.getForEntity("/api/health", Map.class);
        assertEquals(HttpStatus.OK, health.getStatusCode());
        assertEquals("ok", health.getBody().get("status"));
        assertEquals(false, health.getBody().get("storesFileContents"));
        assertEquals("nosniff", health.getHeaders().getFirst("X-Content-Type-Options"));

        ResponseEntity<Map> ice = rest.getForEntity("/api/ice-servers", Map.class);
        assertEquals(HttpStatus.OK, ice.getStatusCode());
        assertNotNull(ice.getBody().get("iceServers"));
        assertNotNull(ice.getBody().get("mode"));
        assertNotNull(ice.getBody().get("turnConfigured"));

        // GET /api/contact must fail closed (403) when no admin key is configured
        assertEquals(HttpStatus.FORBIDDEN, rest.getForEntity("/api/contact", Map.class).getStatusCode());

        HttpHeaders lan = new HttpHeaders();
        lan.setOrigin("http://192.168.1.42:5173");
        assertEquals(HttpStatus.OK, rest.exchange("/api/health", HttpMethod.GET, new HttpEntity<>(lan), String.class).getStatusCode());

        HttpHeaders bad = new HttpHeaders();
        bad.setOrigin("https://evil.example.com");
        assertEquals(HttpStatus.FORBIDDEN, rest.exchange("/api/health", HttpMethod.GET, new HttpEntity<>(bad), String.class).getStatusCode());

        // Authenticate device first to obtain server-derived bearer credential
        ResponseEntity<Map> authRes = rest.postForEntity("/api/devices/auth", Map.of(
                "deviceId", "d1", "name", "Test PC", "deviceType", "desktop", "platform", "Win"
        ), Map.class);
        assertEquals(HttpStatus.OK, authRes.getStatusCode());
        String d1Token = (String) authRes.getBody().get("token");
        assertNotNull(d1Token);
        HttpHeaders d1Headers = new HttpHeaders();
        d1Headers.set("X-Device-Token", d1Token);

        // Unauthenticated metadata read must be rejected (401)
        assertEquals(HttpStatus.UNAUTHORIZED, rest.getForEntity("/api/transfers?deviceId=d1", Map.class).getStatusCode());

        Map<String, Object> txBody = Map.of(
                "id", "tx-1", "name", "../../secret.pdf", "size", 2048, "direction", "received",
                "deviceId", "d1", "status", "completed", "verified", true, "durationSec", 0.4
        );
        ResponseEntity<Map> tx = rest.exchange("/api/transfers", HttpMethod.POST, new HttpEntity<>(txBody, d1Headers), Map.class);
        assertEquals(HttpStatus.OK, tx.getStatusCode());
        assertEquals("secret.pdf", tx.getBody().get("fileName"));
        ResponseEntity<List> list = rest.exchange("/api/transfers?deviceId=d1", HttpMethod.GET, new HttpEntity<>(d1Headers), List.class);
        assertEquals(1, list.getBody().size());
    }

    @Test
    void fullWebSocketSignalingAndSecurityWork() throws Exception {
        TestWsClient s = connectWs();
        TestWsClient r = connectWs();
        TestWsClient x = connectWs();
        try {
            String sid = s.call("register-device", Map.of("deviceId", "s1", "name", "Alice<script>PC", "deviceType", "bad")).path("data").path("selfId").asText();
            JsonNode rReg = r.call("register-device", Map.of("deviceId", "r1", "name", "Bob", "deviceType", "mobile"));
            String rid = rReg.path("data").path("selfId").asText();
            assertFalse(rReg.path("data").path("devices").get(0).path("name").asText().contains("<"));

            assertFalse(s.call("create-session", Map.of("files", List.of())).path("ok").asBoolean());
            assertFalse(s.call("create-session", Map.of("files", List.of(Map.of("name", "big", "size", 3L * 1024 * 1024 * 1024)))).path("ok").asBoolean());

            JsonNode created = s.call("create-session", Map.of("files", List.of(
                    Map.of("id", "f1", "name", "../../etc/passwd", "relativePath", "a/../../b/.env", "size", 1024, "sha256", "bad")
            )));
            String code = created.path("data").path("code").asText();
            String turboToken = created.path("data").path("turboToken").asText();
            assertNotNull(turboToken);
            assertTrue(turboToken.length() >= 24);
            assertEquals("passwd", created.path("data").path("files").get(0).path("name").asText());
            assertEquals("", created.path("data").path("files").get(0).path("sha256").asText());

            // Unauthenticated / bad-token Turbo access must be blocked (403)
            assertEquals(HttpStatus.FORBIDDEN, rest.getForEntity("/api/turbo/" + code + "/f1", String.class).getStatusCode());
            assertEquals(HttpStatus.FORBIDDEN, rest.getForEntity("/api/turbo/" + code + "/f1?token=wrong", String.class).getStatusCode());

            assertFalse(s.call("invite-peer", Map.of("targetSocketId", sid, "code", code)).path("ok").asBoolean());
            assertTrue(s.call("invite-peer", Map.of("targetSocketId", rid, "code", code)).path("ok").asBoolean());
            assertNotNull(r.waitForEvent("incoming-invite", 2000));

            assertTrue(r.call("join-session", Map.of("code", code)).path("ok").asBoolean());
            assertNotNull(s.waitForEvent("peer-joined", 2000));
            assertFalse(x.call("join-session", Map.of("code", code)).path("ok").asBoolean());

            s.emit("webrtc-signal", Map.of("signal", Map.of("type", "offer", "sdp", "v=0\r\ntest")));
            assertNotNull(r.waitForEvent("webrtc-signal", 2000));
            assertNull(x.waitForEvent("webrtc-signal", 250));

            for (int i = 0; i < 20; i++) {
                s.emit("webrtc-signal", Map.of("signal", Map.of("type", "candidate", "candidate", Map.of("candidate", "candidate:1 " + i))));
            }
            assertTrue(s.call("invite-peer", Map.of("targetSocketId", rid, "code", code)).path("ok").asBoolean());

            s.emit("leave-session", Map.of());
            assertNotNull(r.waitForEvent("session-closed", 2000));
        } finally {
            s.close();
            r.close();
            x.close();
        }
    }
}
