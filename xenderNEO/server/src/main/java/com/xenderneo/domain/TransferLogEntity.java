package com.xenderneo.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;

@Entity
@Table(name = "transfer_logs")
public class TransferLogEntity {
    @Id
    @Column(length = 80)
    private String id;

    @Column(name = "session_code", length = 6)
    private String sessionCode;

    @Column(name = "file_id", length = 64)
    private String fileId;

    @Column(name = "file_name", nullable = false, length = 200)
    private String fileName;

    @Column(name = "size_bytes", nullable = false)
    private long sizeBytes;

    @Column(name = "mime_type", nullable = false, length = 120)
    private String mimeType;

    @Column(nullable = false, length = 16)
    private String direction;

    @Column(name = "device_id", nullable = false, length = 64)
    private String deviceId;

    @Column(name = "peer_device_id", length = 64)
    private String peerDeviceId;

    @Column(name = "peer_name", length = 64)
    private String peerName;

    @Column(name = "peer_platform", length = 64)
    private String peerPlatform;

    @Column(nullable = false, length = 32)
    private String status;

    @Column(name = "expected_sha256", length = 64)
    private String expectedSha256;

    @Column(name = "actual_sha256", length = 64)
    private String actualSha256;

    @Column(nullable = false)
    private boolean verified;

    @Column(name = "duration_sec", nullable = false)
    private double durationSec;

    @Column(name = "error_message", length = 255)
    private String errorMessage;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    public TransferLogEntity() {}

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getSessionCode() { return sessionCode; }
    public void setSessionCode(String sessionCode) { this.sessionCode = sessionCode; }
    public String getFileId() { return fileId; }
    public void setFileId(String fileId) { this.fileId = fileId; }
    public String getFileName() { return fileName; }
    public void setFileName(String fileName) { this.fileName = fileName; }
    public long getSizeBytes() { return sizeBytes; }
    public void setSizeBytes(long sizeBytes) { this.sizeBytes = sizeBytes; }
    public String getMimeType() { return mimeType; }
    public void setMimeType(String mimeType) { this.mimeType = mimeType; }
    public String getDirection() { return direction; }
    public void setDirection(String direction) { this.direction = direction; }
    public String getDeviceId() { return deviceId; }
    public void setDeviceId(String deviceId) { this.deviceId = deviceId; }
    public String getPeerDeviceId() { return peerDeviceId; }
    public void setPeerDeviceId(String peerDeviceId) { this.peerDeviceId = peerDeviceId; }
    public String getPeerName() { return peerName; }
    public void setPeerName(String peerName) { this.peerName = peerName; }
    public String getPeerPlatform() { return peerPlatform; }
    public void setPeerPlatform(String peerPlatform) { this.peerPlatform = peerPlatform; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public String getExpectedSha256() { return expectedSha256; }
    public void setExpectedSha256(String expectedSha256) { this.expectedSha256 = expectedSha256; }
    public String getActualSha256() { return actualSha256; }
    public void setActualSha256(String actualSha256) { this.actualSha256 = actualSha256; }
    public boolean isVerified() { return verified; }
    public void setVerified(boolean verified) { this.verified = verified; }
    public double getDurationSec() { return durationSec; }
    public void setDurationSec(double durationSec) { this.durationSec = durationSec; }
    public String getErrorMessage() { return errorMessage; }
    public void setErrorMessage(String errorMessage) { this.errorMessage = errorMessage; }
    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
