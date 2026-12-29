package com.xenderneo.domain;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "sharing_rooms")
public class SharingRoomEntity {
    @Id
    @Column(name = "code", length = 6)
    private String code;

    @Column(name = "sender_device_id", length = 64, nullable = false)
    private String senderDeviceId;

    @Column(name = "max_receivers", nullable = false)
    private int maxReceivers;

    @Column(name = "allow_late_join", nullable = false)
    private boolean allowLateJoin;

    @Column(name = "file_count", nullable = false)
    private int fileCount;

    @Column(name = "total_size_bytes", nullable = false)
    private long totalSizeBytes;

    @Column(name = "state", length = 20, nullable = false)
    private String state;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;

    @Column(name = "closed_at")
    private Instant closedAt;

    public SharingRoomEntity() {}

    public SharingRoomEntity(String code, String senderDeviceId, int maxReceivers, boolean allowLateJoin,
                             int fileCount, long totalSizeBytes, String state, Instant createdAt, Instant expiresAt) {
        this.code = code;
        this.senderDeviceId = senderDeviceId;
        this.maxReceivers = maxReceivers;
        this.allowLateJoin = allowLateJoin;
        this.fileCount = fileCount;
        this.totalSizeBytes = totalSizeBytes;
        this.state = state;
        this.createdAt = createdAt;
        this.expiresAt = expiresAt;
    }

    public String getCode() { return code; }
    public String getSenderDeviceId() { return senderDeviceId; }
    public int getMaxReceivers() { return maxReceivers; }
    public void setMaxReceivers(int maxReceivers) { this.maxReceivers = maxReceivers; }
    public boolean isAllowLateJoin() { return allowLateJoin; }
    public void setAllowLateJoin(boolean allowLateJoin) { this.allowLateJoin = allowLateJoin; }
    public int getFileCount() { return fileCount; }
    public long getTotalSizeBytes() { return totalSizeBytes; }
    public String getState() { return state; }
    public void setState(String state) { this.state = state; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getExpiresAt() { return expiresAt; }
    public Instant getClosedAt() { return closedAt; }
    public void setClosedAt(Instant closedAt) { this.closedAt = closedAt; }
}
