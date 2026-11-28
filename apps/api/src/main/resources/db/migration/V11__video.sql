-- 영상: 길이(ms)와 작업 줄(MAIN·VIDEO)
ALTER TABLE post_media ADD COLUMN duration_ms INT NULL;

ALTER TABLE media_jobs ADD COLUMN lane VARCHAR(8) NOT NULL DEFAULT 'MAIN';

DROP INDEX idx_media_jobs_claim ON media_jobs;
CREATE INDEX idx_media_jobs_claim ON media_jobs (status, lane, priority, next_run_at);
