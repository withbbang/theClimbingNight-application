-- 운영진 수를 판정하는 잠금(등급 변경·탈퇴)이 활성 운영진 id를 인덱스로 찾게 한다. 없으면 users 전체를 훑는다.
CREATE INDEX idx_users_role_status ON users (role, status);
