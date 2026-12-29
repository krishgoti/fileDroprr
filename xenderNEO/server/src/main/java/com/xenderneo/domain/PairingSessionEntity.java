package com.xenderneo.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;

@Entity
@Table(name = "pairing_sessions")
public class PairingSessionEntity {
    @Id
    @Column(length = 6)
    private String code;

    @Column(name = "sender_device_id", nullable = false, length = 64)
    private String senderDeviceId;

    @Column(name = "receiver_device_id", length = 64)
    private String receiverDeviceId;

    @Column(nullable = false, length = 16)
    private String mode;

    @Column(nullable = false, length = 16)
    private String state;

    @Column(name = "file_count", nullable = false)
    private int fileCount;

    @Column(name = "total_size_bytes", nullable = false)
    private long totalSizeBytes;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;

    @Column(name = "closed_at")
    private Instant closedAt;

    @Column(name = "closed_reason", length = 32)
    private String closedReason;

    public PairingSessionEntity() {}

    public PairingSessionEntity(String code, String senderDeviceId, String mode, String state,
                                int fileCount, long totalSizeBytes, Instant createdAt, Instant expiresAt) {
        this.code = code;
        this.senderDeviceId = senderDeviceId;
        this.mode = mode;
        this.state = state;
        this.fileCount = fileCount;
        this.totalSizeBytes = totalSizeBytes;
        this.createdAt = createdAt;
        this.expiresAt = expiresAt;
    }

    public String getCode() { return code; }
    public String getSenderDeviceId() { return senderDeviceId; }
    public String getReceiverDeviceId() { return receiverDeviceId; }
    public void setReceiverDeviceId(String receiverDeviceId) { this.receiverDeviceId = receiverDeviceId; }
    public String getMode() { return mode; }
    public String getState() { return state; }
    public void setState(String state) { this.state = state; }
    public int getFileCount() { return fileCount; }
    public long getTotalSizeBytes() { return totalSizeBytes; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getExpiresAt() { return expiresAt; }
    public Instant getClosedAt() { return closedAt; }
    public void setClosedAt(Instant closedAt) { this.closedAt = closedAt; }
    public String getClosedReason() { return closedReason; }
    public void setClosedReason(String closedReason) { this.closedReason = closedReason; }
}
