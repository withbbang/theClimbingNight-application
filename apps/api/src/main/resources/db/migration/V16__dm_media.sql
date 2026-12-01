CREATE TABLE dm_media (
    id                BIGINT       NOT NULL AUTO_INCREMENT,
    room_id           BIGINT       NOT NULL,
    uploader_id       BIGINT       NOT NULL,
    client_message_id CHAR(36)     NOT NULL,
    message_id        BIGINT       NULL,
    status            VARCHAR(16)  NOT NULL,
    upload_key        VARCHAR(128) NOT NULL,
    large_key         VARCHAR(128) NOT NULL,
    small_key         VARCHAR(128) NOT NULL,
    original_path     VARCHAR(255) NULL,
    byte_size         BIGINT       NOT NULL,
    width             INT          NULL,
    height            INT          NULL,
    failure_notified  BOOLEAN      NOT NULL DEFAULT FALSE,
    created_at        DATETIME(6)  NOT NULL,
    updated_at        DATETIME(6)  NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uk_dm_media_uploader_client UNIQUE (uploader_id, client_message_id),
    CONSTRAINT uk_dm_media_message UNIQUE (message_id),
    CONSTRAINT fk_dm_media_room FOREIGN KEY (room_id) REFERENCES dm_rooms (id),
    CONSTRAINT fk_dm_media_uploader FOREIGN KEY (uploader_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE INDEX idx_dm_media_status ON dm_media (status);
CREATE INDEX idx_dm_media_uploader_created ON dm_media (uploader_id, created_at);
