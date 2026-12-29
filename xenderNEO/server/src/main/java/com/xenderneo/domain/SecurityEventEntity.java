package com.xenderneo.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;

@Entity
@Table(name = "security_events")
public class SecurityEventEntity {
    @Id
    @Column(length = 64)
    private String id;

    @Column(name = "device_id", nullable = false, length = 64)
    private String deviceId;

    @Column(name = "event_type", nullable = false, length = 40)
    private String eventType;

    @Column(nullable = false, length = 160)
    private String title;

    @Column(nullable = false, length = 400)
    private String detail;

    @Column(nullable = false, length = 16)
    private String severity;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    public SecurityEventEntity() {}

    public SecurityEventEntity(String id, String deviceId, String eventType, String title,
                               String detail, String severity, Instant createdAt) {
        this.id = id;
        this.deviceId = deviceId;
        this.eventType = eventType;
        this.title = title;
        this.detail = detail;
        this.severity = severity;
        this.createdAt = createdAt;
    }

    public String getId() { return id; }
    public String getDeviceId() { return deviceId; }
    public String getEventType() { return eventType; }
    public String getTitle() { return title; }
    public String getDetail() { return detail; }
    public String getSeverity() { return severity; }
    public Instant getCreatedAt() { return createdAt; }
}
