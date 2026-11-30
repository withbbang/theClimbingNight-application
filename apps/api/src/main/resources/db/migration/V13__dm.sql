CREATE TABLE dm_rooms (
    id              BIGINT       NOT NULL AUTO_INCREMENT,
    type            VARCHAR(16)  NOT NULL,
    title           VARCHAR(30)  NULL,
    direct_key      VARCHAR(41)  NULL,
    last_message_id BIGINT       NULL,
    last_message_at DATETIME(6)  NULL,
    created_by      BIGINT       NOT NULL,
    created_at      DATETIME(6)  NOT NULL,
    updated_at      DATETIME(6)  NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uk_dm_rooms_direct_key UNIQUE (direct_key),
    CONSTRAINT fk_dm_rooms_created_by FOREIGN KEY (created_by) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE INDEX idx_dm_rooms_last_message ON dm_rooms (last_message_id);

CREATE TABLE dm_room_members (
    room_id                 BIGINT      NOT NULL,
    user_id                 BIGINT      NOT NULL,
    visible_from_message_id BIGINT      NOT NULL DEFAULT 0,
    last_read_message_id    BIGINT      NOT NULL DEFAULT 0,
    muted                   BOOLEAN     NOT NULL DEFAULT FALSE,
    left_at                 DATETIME(6) NULL,
    left_message_id         BIGINT      NULL,
    joined_at               DATETIME(6) NOT NULL,
    created_at              DATETIME(6) NOT NULL,
    updated_at              DATETIME(6) NOT NULL,
    PRIMARY KEY (room_id, user_id),
    CONSTRAINT fk_dm_room_members_room FOREIGN KEY (room_id) REFERENCES dm_rooms (id),
    CONSTRAINT fk_dm_room_members_user FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE INDEX idx_dm_room_members_user ON dm_room_members (user_id, left_at);

CREATE TABLE dm_messages (
    id                BIGINT        NOT NULL AUTO_INCREMENT,
    room_id           BIGINT        NOT NULL,
    sender_id         BIGINT        NULL,
    type              VARCHAR(16)   NOT NULL,
    body              VARCHAR(1000) NULL,
    system_payload    JSON          NULL,
    media_id          BIGINT        NULL,
    status            VARCHAR(16)   NOT NULL,
    deleted_at        DATETIME(6)   NULL,
    client_message_id CHAR(36)      NULL,
    created_at        DATETIME(6)   NOT NULL,
    updated_at        DATETIME(6)   NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uk_dm_messages_sender_client UNIQUE (sender_id, client_message_id),
    CONSTRAINT fk_dm_messages_room FOREIGN KEY (room_id) REFERENCES dm_rooms (id),
    CONSTRAINT fk_dm_messages_sender FOREIGN KEY (sender_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE INDEX idx_dm_messages_room ON dm_messages (room_id, id);
