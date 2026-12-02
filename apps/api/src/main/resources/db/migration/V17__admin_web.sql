CREATE TABLE web_sessions (
    id           BIGINT      NOT NULL AUTO_INCREMENT,
    user_id      BIGINT      NOT NULL,
    token_hash   CHAR(64)    NOT NULL,
    created_at   DATETIME(6) NOT NULL,
    last_used_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uk_web_sessions_token_hash UNIQUE (token_hash),
    CONSTRAINT fk_web_sessions_user FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE INDEX idx_web_sessions_user ON web_sessions (user_id);
CREATE INDEX idx_web_sessions_last_used ON web_sessions (last_used_at);

CREATE TABLE role_change_logs (
    id             BIGINT      NOT NULL AUTO_INCREMENT,
    actor_user_id  BIGINT      NOT NULL,
    target_user_id BIGINT      NOT NULL,
    from_role      VARCHAR(16) NOT NULL,
    to_role        VARCHAR(16) NOT NULL,
    created_at     DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT fk_role_change_logs_actor FOREIGN KEY (actor_user_id) REFERENCES users (id),
    CONSTRAINT fk_role_change_logs_target FOREIGN KEY (target_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE INDEX idx_role_change_logs_target ON role_change_logs (target_user_id);
