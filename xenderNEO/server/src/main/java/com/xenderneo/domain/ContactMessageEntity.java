package com.xenderneo.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;

@Entity
@Table(name = "contact_messages")
public class ContactMessageEntity {
    @Id
    @Column(length = 64)
    private String id;

    @Column(nullable = false, length = 80)
    private String name;

    @Column(nullable = false, length = 120)
    private String email;

    @Column(length = 30)
    private String phone;

    @Column(nullable = false, length = 80)
    private String reason;

    @Column(nullable = false, length = 1500)
    private String message;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    public ContactMessageEntity() {}

    public ContactMessageEntity(String id, String name, String email, String phone,
                                String reason, String message, Instant createdAt) {
        this.id = id;
        this.name = name;
        this.email = email;
        this.phone = phone;
        this.reason = reason;
        this.message = message;
        this.createdAt = createdAt;
    }

    public String getId() { return id; }
    public String getName() { return name; }
    public String getEmail() { return email; }
    public String getPhone() { return phone; }
    public String getReason() { return reason; }
    public String getMessage() { return message; }
    public Instant getCreatedAt() { return createdAt; }
}
