package com.xenderneo.repository;

import com.xenderneo.domain.TransferLogEntity;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface TransferLogRepository extends JpaRepository<TransferLogEntity, String> {
    List<TransferLogEntity> findTop100ByDeviceIdOrderByUpdatedAtDesc(String deviceId);
    void deleteByDeviceId(String deviceId);
    long countByDeviceIdAndVerifiedTrue(String deviceId);
}
