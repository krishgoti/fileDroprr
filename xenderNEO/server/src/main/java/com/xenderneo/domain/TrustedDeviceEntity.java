package com.xenderneo.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;

@Entity
@Table(name = "trusted_devices")
public class TrustedDeviceEntity {
    @Id
    @Column(length = 140)
    private String id;

    @Column(name = "owner_device_id", nullable = false, length = 64)
    private String ownerDeviceId;

    @Column(name = "trusted_device_id", nullable = false, length = 64)
    private String trustedDeviceId;

    @Column(name = "trusted_name", nullable = false, length = 64)
    private String trustedName;

    @Column(name = "trusted_type", nullable = false, length = 16)
    private String trustedType;

    @Column(name = "trusted_platform", nullable = false, length = 64)
    private String trustedPlatform;

    @Column(name = "trusted_at", nullable = false)
    private Instant trustedAt;

    @Column(name = "last_connected_at", nullable = false)
    private Instant lastConnectedAt;

    public TrustedDeviceEntity() {}

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getOwnerDeviceId() { return ownerDeviceId; }
    public void setOwnerDeviceId(String ownerDeviceId) { this.ownerDeviceId = ownerDeviceId; }
    public String getTrustedDeviceId() { return trustedDeviceId; }
    public void setTrustedDeviceId(String trustedDeviceId) { this.trustedDeviceId = trustedDeviceId; }
    public String getTrustedName() { return trustedName; }
    public void setTrustedName(String trustedName) { this.trustedName = trustedName; }
    public String getTrustedType() { return trustedType; }
    public void setTrustedType(String trustedType) { this.trustedType = trustedType; }
    public String getTrustedPlatform() { return trustedPlatform; }
    public void setTrustedPlatform(String trustedPlatform) { this.trustedPlatform = trustedPlatform; }
    public Instant getTrustedAt() { return trustedAt; }
    public void setTrustedAt(Instant trustedAt) { this.trustedAt = trustedAt; }
    public Instant getLastConnectedAt() { return lastConnectedAt; }
    public void setLastConnectedAt(Instant lastConnectedAt) { this.lastConnectedAt = lastConnectedAt; }
}
