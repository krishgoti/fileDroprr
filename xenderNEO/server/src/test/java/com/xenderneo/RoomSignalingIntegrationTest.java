package com.xenderneo;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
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
class RoomSignalingIntegrationTest {
    @LocalServerPort int port;
    @Autowired ObjectMapper mapper;

    private static final class Ws {
        final WebSocketSession s;
        final BlockingQueue<JsonNode> q;
        final ObjectMapper mapper;
        Ws(WebSocketSession s, BlockingQueue<JsonNode> q, ObjectMapper mapper) { this.s = s; this.q = q; this.mapper = mapper; }

        JsonNode call(String type, Map<String, Object> payload) throws Exception {
            String rid = UUID.randomUUID().toString();
            Map<String, Object> env = new HashMap<>();
            env.put("type", type);
            env.put("requestId", rid);
            env.put("payload", payload == null ? Map.of() : payload);
            s.sendMessage(new TextMessage(mapper.writeValueAsString(env)));
            long deadline = System.currentTimeMillis() + 5000;
            List<JsonNode> deferred = new ArrayList<>();
            try {
                while (System.currentTimeMillis() < deadline) {
                    JsonNode m = q.poll(250, TimeUnit.MILLISECONDS);
                    if (m == null) continue;
                    if ("ack".equals(m.path("type").asText()) && rid.equals(m.path("requestId").asText())) return m;
                    deferred.add(m);
                }
                fail("Timeout waiting for ack of " + type);
                return null;
            } finally {
                q.addAll(deferred);
            }
        }

        void emit(String type, Map<String, Object> payload) throws Exception {
            s.sendMessage(new TextMessage(mapper.writeValueAsString(Map.of("type", type, "payload", payload))));
        }

        JsonNode waitFor(String eventType, long timeoutMs) throws Exception {
            long deadline = System.currentTimeMillis() + timeoutMs;
            List<JsonNode> deferred = new ArrayList<>();
            try {
                while (System.currentTimeMillis() < deadline) {
                    JsonNode m = q.poll(150, TimeUnit.MILLISECONDS);
                    if (m == null) continue;
                    if (eventType.equals(m.path("type").asText())) return m;
                    deferred.add(m);
                }
                return null;
            } finally {
                q.addAll(deferred);
            }
        }

        void close() throws Exception { if (s.isOpen()) s.close(); }
    }

    private Ws connect() throws Exception {
        BlockingQueue<JsonNode> q = new LinkedBlockingQueue<>();
        WebSocketSession s = new StandardWebSocketClient().execute(new TextWebSocketHandler() {
            @Override protected void handleTextMessage(WebSocketSession session, TextMessage message) throws Exception {
                q.add(mapper.readTree(message.getPayload()));
            }
        }, URI.create("ws://localhost:" + port + "/ws/signaling").toString()).get(5, TimeUnit.SECONDS);
        return new Ws(s, q, mapper);
    }

    @Test
    void multiDeviceRoomApprovalLimitLateJoinAndSignalIsolationWork() throws Exception {
        Ws host = connect();
        Ws rx1 = connect();
        Ws rx2 = connect();
        Ws rx3 = connect();
        try {
            host.call("register-device", Map.of("deviceId", "h1", "name", "Host PC", "deviceType", "desktop"));
            rx1.call("register-device", Map.of("deviceId", "r1", "name", "iPhone", "deviceType", "mobile"));
            rx2.call("register-device", Map.of("deviceId", "r2", "name", "Android", "deviceType", "mobile"));
            rx3.call("register-device", Map.of("deviceId", "r3", "name", "Extra", "deviceType", "tablet"));

            JsonNode created = host.call("create-room", Map.of(
                    "maxReceivers", 2,
                    "allowLateJoin", false,
                    "files", List.of(Map.of("id", "rf1", "name", "deck.pdf", "size", 4096))
            ));
            assertTrue(created.path("ok").asBoolean());
            String code = created.path("data").path("code").asText();

            // Two receivers join cleanly
            JsonNode j1 = rx1.call("join-room", Map.of("code", code));
            JsonNode j2 = rx2.call("join-room", Map.of("code", code));
            assertTrue(j1.path("ok").asBoolean());
            assertTrue(j2.path("ok").asBoolean());
            String id1 = j1.path("data").path("receiverId").asText();
            String id2 = j2.path("data").path("receiverId").asText();
            assertNotEquals(id1, id2);

            // Third receiver blocked by maxReceivers=2
            assertFalse(rx3.call("join-room", Map.of("code", code)).path("ok").asBoolean());

            // Approve rx1 & rx2
            assertTrue(host.call("approve-room-receiver", Map.of("code", code, "receiverId", id1)).path("ok").asBoolean());
            assertTrue(host.call("approve-room-receiver", Map.of("code", code, "receiverId", id2)).path("ok").asBoolean());
            assertNotNull(rx1.waitFor("room-approved", 2000));
            assertNotNull(rx2.waitFor("room-approved", 2000));

            // Targeted signal to rx1 must NOT leak to rx2
            host.emit("room-signal", Map.of("targetReceiverId", id1, "signal", Map.of("type", "offer", "sdp", "v=0\r\nonly-rx1")));
            JsonNode got1 = rx1.waitFor("room-signal", 2000);
            assertNotNull(got1);
            assertTrue(got1.path("data").path("signal").path("sdp").asText().contains("only-rx1"));
            assertNull(rx2.waitFor("room-signal", 250));

            // Cancel rx1 individually -> rx2 stays active & late join false still blocks rx3
            assertTrue(host.call("cancel-room-receiver", Map.of("code", code, "receiverId", id1)).path("ok").asBoolean());
            assertNotNull(rx1.waitFor("room-cancelled", 2000));
            assertFalse(rx3.call("join-room", Map.of("code", code)).path("ok").asBoolean());

            // Enable late join -> rx3 can now join!
            assertTrue(host.call("update-room-options", Map.of("code", code, "allowLateJoin", true)).path("ok").asBoolean());
            assertTrue(rx3.call("join-room", Map.of("code", code)).path("ok").asBoolean());

            // Host closes room -> rx2 notified
            host.emit("leave-room", Map.of());
            assertNotNull(rx2.waitFor("room-closed", 2000));
        } finally {
            host.close(); rx1.close(); rx2.close(); rx3.close();
        }
    }
}
