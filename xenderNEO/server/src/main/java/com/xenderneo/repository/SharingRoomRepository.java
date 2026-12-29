package com.xenderneo.repository;

import com.xenderneo.domain.SharingRoomEntity;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;

public interface SharingRoomRepository extends JpaRepository<SharingRoomEntity, String> {
    List<SharingRoomEntity> findByClosedAtIsNullAndExpiresAtBefore(Instant now);
}
