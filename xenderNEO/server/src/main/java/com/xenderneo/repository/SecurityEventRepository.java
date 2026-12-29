package com.xenderneo.repository;

import com.xenderneo.domain.SecurityEventEntity;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface SecurityEventRepository extends JpaRepository<SecurityEventEntity, String> {
    List<SecurityEventEntity> findTop100ByDeviceIdOrderByCreatedAtDesc(String deviceId);
    void deleteByDeviceId(String deviceId);
}
