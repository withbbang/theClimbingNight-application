-- DM 새 메시지 푸시 알림 설정. 기존 사용자는 켜진 상태로 시작한다.
ALTER TABLE notification_settings ADD COLUMN dm BOOLEAN NOT NULL DEFAULT TRUE;
