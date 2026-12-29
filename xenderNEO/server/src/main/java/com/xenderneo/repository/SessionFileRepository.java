package com.xenderneo.repository;

import com.xenderneo.domain.SessionFileEntity;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface SessionFileRepository extends JpaRepository<SessionFileEntity, String> {
    List<SessionFileEntity> findBySessionCode(String sessionCode);
}
