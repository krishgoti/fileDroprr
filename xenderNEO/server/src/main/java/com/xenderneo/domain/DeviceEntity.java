package com.xenderneo.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;

@Entity
@Table(name = "devices")
public class DeviceEntity {
    @Id
    @Column(name = "device_id", length = 64)
    private String deviceId;

    @Column(nullable = false, length = 64)
    private String name;

    @Column(name = "device_type", nullable = false, length = 16)
    private String deviceType;

    @Column(nullable = false, length = 64)
    private String platform;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "last_seen_at", nullable = false)
    private Instant lastSeenAt;

    @Column(name = "auth_token_hash", length = 64)
    private String authTokenHash;

    public DeviceEntity() {}

    public DeviceEntity(String deviceId, String name, String deviceType, String platform, Instant now) {
        this.deviceId = deviceId;
        this.name = name;
        this.deviceType = deviceType;
        this.platform = platform;
        this.createdAt = now;
        this.lastSeenAt = now;
    }

    public String getDeviceId() { return deviceId; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getDeviceType() { return deviceType; }
    public void setDeviceType(String deviceType) { this.deviceType = deviceType; }
    public String getPlatform() { return platform; }
    public void setPlatform(String platform) { this.platform = platform; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getLastSeenAt() { return lastSeenAt; }
    public void setLastSeenAt(Instant lastSeenAt) { this.lastSeenAt = lastSeenAt; }
    public String getAuthTokenHash() { return authTokenHash; }
    public void setAuthTokenHash(String authTokenHash) { this.authTokenHash = authTokenHash; }
}
