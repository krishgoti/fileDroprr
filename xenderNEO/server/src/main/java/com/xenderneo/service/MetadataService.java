package com.xenderneo.service;

import com.xenderneo.domain.ContactMessageEntity;
import com.xenderneo.domain.SecurityEventEntity;
import com.xenderneo.domain.TransferLogEntity;
import com.xenderneo.domain.TrustedDeviceEntity;
import com.xenderneo.repository.ContactMessageRepository;
import com.xenderneo.repository.DeviceRepository;
import com.xenderneo.repository.SecurityEventRepository;
import com.xenderneo.repository.TransferLogRepository;
import com.xenderneo.repository.TrustedDeviceRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
public class MetadataService {
    private final TransferLogRepository transferRepo;
    private final TrustedDeviceRepository trustedRepo;
    private final SecurityEventRepository eventRepo;
    private final DeviceRepository deviceRepo;
    private final ContactMessageRepository contactRepo;

    public MetadataService(TransferLogRepository transferRepo, TrustedDeviceRepository trustedRepo,
                           SecurityEventRepository eventRepo, DeviceRepository deviceRepo,
                           ContactMessageRepository contactRepo) {
        this.transferRepo = transferRepo;
        this.trustedRepo = trustedRepo;
        this.eventRepo = eventRepo;
        this.deviceRepo = deviceRepo;
        this.contactRepo = contactRepo;
    }

    public List<TransferLogEntity> listTransfers(String deviceId) {
        return transferRepo.findTop100ByDeviceIdOrderByUpdatedAtDesc(Sanitizer.text(deviceId, 64, "default"));
    }

    @Transactional
    public TransferLogEntity saveTransfer(Map<String, Object> body) {
        Instant now = Instant.now();
        String deviceId = Sanitizer.text(str(body.get("deviceId")), 64, "default");
        String id = Sanitizer.text(str(body.get("id")), 80, "tx-" + UUID.randomUUID());
        TransferLogEntity e = transferRepo.findById(id).orElse(null);
        if (e != null) {
            if (!deviceId.equals(e.getDeviceId())) {
                throw new SecurityException("Cannot overwrite another device's transfer record.");
            }
        } else {
            e = new TransferLogEntity();
            e.setId(id);
            e.setCreatedAt(now);
            e.setDeviceId(deviceId);
        }
        e.setSessionCode(optCode(str(body.get("sessionCode"))));
        e.setFileId(Sanitizer.text(str(body.get("fileId")), 64, null));
        e.setFileName(Sanitizer.filename(str(body.get("name"))));
        e.setSizeBytes(Math.max(0L, toLong(body.get("size"))));
        e.setMimeType(Sanitizer.mimeType(str(body.get("type"))));
        e.setDirection("sent".equalsIgnoreCase(str(body.get("direction"))) ? "sent" : "received");
        e.setPeerDeviceId(optText(str(body.get("peerDeviceId")), 64));
        e.setPeerName(optText(str(body.get("peerName")), 64));
        e.setPeerPlatform(optText(str(body.get("peerPlatform")), 64));
        e.setStatus(Sanitizer.transferStatus(str(body.get("status"))));
        e.setExpectedSha256(optSha(str(body.get("expectedHash"))));
        e.setActualSha256(optSha(str(body.get("actualHash"))));
        e.setVerified(Boolean.TRUE.equals(body.get("verified")));
        e.setDurationSec(Math.max(0.0, toDouble(body.get("durationSec"))));
        e.setErrorMessage(optText(str(body.get("errorMessage")), 255));
        e.setUpdatedAt(now);
        return transferRepo.save(e);
    }

    @Transactional
    public void clearTransfers(String deviceId) {
        transferRepo.deleteByDeviceId(Sanitizer.text(deviceId, 64, "default"));
    }

    public List<TrustedDeviceEntity> listTrusted(String ownerDeviceId) {
        return trustedRepo.findByOwnerDeviceIdOrderByLastConnectedAtDesc(Sanitizer.text(ownerDeviceId, 64, "default"));
    }

    @Transactional
    public TrustedDeviceEntity trustDevice(String ownerDeviceId, Map<String, Object> body) {
        String owner = Sanitizer.text(ownerDeviceId, 64, "default");
        String target = Sanitizer.text(str(body.get("deviceId")), 64, "");
        if (target.isEmpty()) throw new IllegalArgumentException("deviceId is required");
        Instant now = Instant.now();
        String pk = owner + "::" + target;
        TrustedDeviceEntity e = trustedRepo.findById(pk).orElseGet(() -> {
            TrustedDeviceEntity n = new TrustedDeviceEntity();
            n.setId(pk);
            n.setOwnerDeviceId(owner);
            n.setTrustedDeviceId(target);
            n.setTrustedAt(now);
            return n;
        });
        e.setTrustedName(Sanitizer.text(str(body.get("name")), 64, "Trusted Device"));
        e.setTrustedType(Sanitizer.deviceType(str(body.get("deviceType"))));
        e.setTrustedPlatform(Sanitizer.text(str(body.get("platform")), 64, "Browser"));
        e.setLastConnectedAt(now);
        return trustedRepo.save(e);
    }

    @Transactional
    public void untrustDevice(String ownerDeviceId, String trustedDeviceId) {
        trustedRepo.deleteByOwnerDeviceIdAndTrustedDeviceId(
                Sanitizer.text(ownerDeviceId, 64, "default"),
                Sanitizer.text(trustedDeviceId, 64, "")
        );
    }

    public List<SecurityEventEntity> listEvents(String deviceId) {
        return eventRepo.findTop100ByDeviceIdOrderByCreatedAtDesc(Sanitizer.text(deviceId, 64, "default"));
    }

    @Transactional
    public SecurityEventEntity logEvent(String deviceId, String type, String title, String detail, String severity) {
        return eventRepo.save(new SecurityEventEntity(
                UUID.randomUUID().toString(),
                Sanitizer.text(deviceId, 64, "default"),
                Sanitizer.text(type, 40, "event"),
                Sanitizer.text(title, 160, "Event"),
                Sanitizer.text(detail, 400, ""),
                Sanitizer.severity(severity),
                Instant.now()
        ));
    }

    @Transactional
    public void clearEvents(String deviceId) {
        eventRepo.deleteByDeviceId(Sanitizer.text(deviceId, 64, "default"));
    }

    @Transactional
    public ContactMessageEntity saveContact(Map<String, Object> body) {
        String name = Sanitizer.text(str(body.get("name")), 80, "");
        String email = Sanitizer.text(str(body.get("email")), 120, "");
        String phone = Sanitizer.text(str(body.get("phone")), 30, "");
        String reason = Sanitizer.text(str(body.get("reason")), 80, "General Inquiry");
        String message = Sanitizer.text(str(body.get("message")), 1500, "");
        if (name.isEmpty()) throw new IllegalArgumentException("Please enter your name.");
        if (email.isEmpty() || !email.contains("@")) throw new IllegalArgumentException("Please enter a valid email address.");
        if (message.isEmpty()) throw new IllegalArgumentException("Please tell us why you are contacting us.");
        return contactRepo.save(new ContactMessageEntity(UUID.randomUUID().toString(), name, email, phone, reason, message, Instant.now()));
    }

    public List<ContactMessageEntity> listContacts() {
        return contactRepo.findTop50ByOrderByCreatedAtDesc();
    }

    public Map<String, Object> stats(String deviceId) {
        String safeId = Sanitizer.text(deviceId, 64, "default");
        return Map.of(
                "totalDevicesSeen", deviceRepo.count(),
                "verifiedTransfers", transferRepo.countByDeviceIdAndVerifiedTrue(safeId),
                "trustedDevices", trustedRepo.findByOwnerDeviceIdOrderByLastConnectedAtDesc(safeId).size()
        );
    }

    private static String str(Object o) { return o instanceof String s ? s : null; }
    private static String optText(String s, int max) { return s == null || s.isBlank() ? null : Sanitizer.text(s, max, null); }
    private static String optCode(String s) { return s != null && Sanitizer.CODE_PATTERN.matcher(s.trim().toUpperCase()).matches() ? s.trim().toUpperCase() : null; }
    private static String optSha(String s) { String x = Sanitizer.sha256(s); return x.isEmpty() ? null : x; }
    private static long toLong(Object o) { return o instanceof Number n ? n.longValue() : 0L; }
    private static double toDouble(Object o) { return o instanceof Number n ? n.doubleValue() : 0.0; }
}
