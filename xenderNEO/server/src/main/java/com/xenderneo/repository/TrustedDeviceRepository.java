package com.xenderneo.repository;

import com.xenderneo.domain.TrustedDeviceEntity;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface TrustedDeviceRepository extends JpaRepository<TrustedDeviceEntity, String> {
    List<TrustedDeviceEntity> findByOwnerDeviceIdOrderByLastConnectedAtDesc(String ownerDeviceId);
    void deleteByOwnerDeviceIdAndTrustedDeviceId(String ownerDeviceId, String trustedDeviceId);
}
