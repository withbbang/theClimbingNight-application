-- 게시 요청 시각. 하루 영상 상한을 초안 생성 시각이 아니라 게시한 시각으로 센다.
-- published_at은 처음 보이게 될 때 정해져서 처리 중(PENDING)인 글은 비어 있다.
ALTER TABLE posts ADD COLUMN submitted_at DATETIME(6) NULL;

UPDATE posts SET submitted_at = COALESCE(published_at, created_at) WHERE status <> 'DRAFT';
