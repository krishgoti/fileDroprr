package com.xenderneo.repository;

import com.xenderneo.domain.TransferParticipantEntity;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface TransferParticipantRepository extends JpaRepository<TransferParticipantEntity, String> {
    List<TransferParticipantEntity> findByRoomCode(String roomCode);
}
