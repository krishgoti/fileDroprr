package com.xenderneo.repository;

import com.xenderneo.domain.PairingSessionEntity;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;

public interface PairingSessionRepository extends JpaRepository<PairingSessionEntity, String> {
    List<PairingSessionEntity> findByClosedAtIsNullAndExpiresAtBefore(Instant now);
}
