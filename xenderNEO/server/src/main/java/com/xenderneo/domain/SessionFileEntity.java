package com.xenderneo.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "session_files")
public class SessionFileEntity {
    @Id
    @Column(length = 128)
    private String id;

    @Column(name = "session_code", nullable = false, length = 6)
    private String sessionCode;

    @Column(nullable = false, length = 200)
    private String name;

    @Column(name = "relative_path", nullable = false, length = 300)
    private String relativePath;

    @Column(name = "size_bytes", nullable = false)
    private long sizeBytes;

    @Column(name = "mime_type", nullable = false, length = 120)
    private String mimeType;

    @Column(nullable = false, length = 64)
    private String sha256;

    public SessionFileEntity() {}

    public SessionFileEntity(String id, String sessionCode, String name, String relativePath,
                             long sizeBytes, String mimeType, String sha256) {
        this.id = id;
        this.sessionCode = sessionCode;
        this.name = name;
        this.relativePath = relativePath;
        this.sizeBytes = sizeBytes;
        this.mimeType = mimeType;
        this.sha256 = sha256;
    }

    public String getId() { return id; }
    public String getSessionCode() { return sessionCode; }
    public String getName() { return name; }
    public String getRelativePath() { return relativePath; }
    public long getSizeBytes() { return sizeBytes; }
    public String getMimeType() { return mimeType; }
    public String getSha256() { return sha256; }
}
