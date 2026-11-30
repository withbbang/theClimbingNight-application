-- DM 신고 시점의 신고자 보이는 시작점. 신고자가 나중에 나가거나 탈퇴해도 운영진 맥락 범위를 유지한다.
CREATE TABLE dm_report_scopes (
    report_id               BIGINT      NOT NULL,
    visible_from_message_id BIGINT      NOT NULL,
    created_at              DATETIME(6) NOT NULL,
    updated_at              DATETIME(6) NOT NULL,
    PRIMARY KEY (report_id),
    CONSTRAINT fk_dm_report_scopes_report FOREIGN KEY (report_id) REFERENCES reports (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
