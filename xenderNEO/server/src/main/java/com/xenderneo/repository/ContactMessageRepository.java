package com.xenderneo.repository;

import com.xenderneo.domain.ContactMessageEntity;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface ContactMessageRepository extends JpaRepository<ContactMessageEntity, String> {
    List<ContactMessageEntity> findTop50ByOrderByCreatedAtDesc();
}
