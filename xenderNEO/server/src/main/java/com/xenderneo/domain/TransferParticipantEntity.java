package com.xenderneo.domain;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "transfer_participants")
public class TransferParticipantEntity {
    @Id
    @Column(name = "id", length = 80)
    private String id;

    @Column(name = "room_code", length = 6, nullable = false)
    private String roomCode;

    @Column(name = "receiver_id", length = 40, nullable = false)
    private String receiverId;

    @Column(name = "receiver_device_id", length = 64, nullable = false)
    private String receiverDeviceId;

    @Column(name = "receiver_name", length = 64, nullable = false)
    private String receiverName;

    @Column(name = "receiver_platform", length = 64, nullable = false)
    private String receiverPlatform;

    @Column(name = "status", length = 24, nullable = false)
    private String status;

    @Column(name = "joined_at", nullable = false)
    private Instant joinedAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    public TransferParticipantEntity() {}

    public TransferParticipantEntity(String id, String roomCode, String receiverId, String receiverDeviceId,
                                     String receiverName, String receiverPlatform, String status,
                                     Instant joinedAt, Instant updatedAt) {
        this.id = id;
        this.roomCode = roomCode;
        this.receiverId = receiverId;
        this.receiverDeviceId = receiverDeviceId;
        this.receiverName = receiverName;
        this.receiverPlatform = receiverPlatform;
        this.status = status;
        this.joinedAt = joinedAt;
        this.updatedAt = updatedAt;
    }

    public String getId() { return id; }
    public String getRoomCode() { return roomCode; }
    public String getReceiverId() { return receiverId; }
    public String getReceiverDeviceId() { return receiverDeviceId; }
    public String getReceiverName() { return receiverName; }
    public String getReceiverPlatform() { return receiverPlatform; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public Instant getJoinedAt() { return joinedAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
