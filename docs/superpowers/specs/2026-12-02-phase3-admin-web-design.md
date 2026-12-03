# 3단계 관리자 웹 설계

작성 2026-12-02. 정본 설계는 `docs/architecture.md`이고, 이 문서는 3단계 관리자 웹을 계획으로 옮길 수 있게 구체화한 것이다. 확정되면 `architecture.md`의 6장(ADMIN 지정), 6장 명부 CSV(스크립트 → 웹), 9장 화면 표, 10장 데이터 모델을 이 문서에 맞춰 고친다.

표기: **(결정)** 은 사용자가 정한 것, **(제안)** 은 설계자가 정한 기본값이다. 제안은 계획 단계에서 바꿀 수 있다.

## 1. 목적

운영진이 **평소 운영을 PC 브라우저에서** 하게 한다 **(결정)**. 지금은 모든 운영을 앱의 운영진 메뉴(휴대폰)에서 해야 해서 회원 수백 명을 훑거나 여러 건을 한 번에 처리하기 어렵고, ADMIN 지정은 DB를 직접 고쳐야 한다.

실패로 볼 것(기술적으로 동작해도): 운영진이 아닌 사람이 웹 세션을 얻거나 유지함 / 강등된 운영진이 웹에서 계속 쓸 수 있음 / 다른 사이트가 로그인한 운영진 브라우저로 쓰기 요청을 보낼 수 있음(CSRF) / 운영진이 모두 강등돼 아무도 운영진이 아님 / 웹 때문에 앱·공개 웹뷰 페이지가 깨짐 / web 컨테이너가 256MB를 넘김 / 웹과 앱에서 같은 동작의 규칙이 다름(도메인 로직이 웹에 생김).

## 2. 범위

### 하는 것

- 웹 로그인: 앱에서 받은 일회용 코드로 웹 세션 만들기, 로그아웃, 모든 기기에서 로그아웃
- 앱 운영진 화면 전부를 PC 레이아웃으로: 벙 개설·수정·복제·취소, 신청자 관리(내보내기·늦은 취소 기록), 참석 보정, 승인 대기·일괄 승인, 회원 목록·자격 해제, 블랙리스트, 공지, 문의 답변, 신고, 앱 설정(소모임 링크)
- 웹 전용 **(결정)**
  - 회원 큰 표: 참석률·블랙리스트 횟수 열, 기간 선택, 정렬·필터
  - 노쇼 일괄 표시(벙 하나에서 여러 명의 참석 결과를 한 번에)
  - 운영진 관리와 회원 등급 설정(MEMBER ↔ ADMIN)
- 웹 전용 **(제안)**: 명부 CSV 업로드와 결과 표, 명부 검색, 명부 메모 수정, "처리할 일" 첫 화면, 벙 목록 화면(앱은 홈·벙 탭의 일정에서 들어가고 운영진 전용 목록이 없음), 앱 설정 수정 화면(API `PUT /app-settings`는 있지만 앱에 수정 화면이 없음)
- 앱: 운영진 메뉴에 "웹 로그인"(코드 보여 주기) 화면 하나, 탈퇴 화면의 마지막 운영진 거절 메시지

### 안 하는 것

- 앱 운영진 화면 없애기. 앱 운영진 화면은 지금 그대로 둔다 **(제안: 벙 현장에서 참석 보정·알림 받고 바로 승인은 휴대폰이 편하다)**
- 웹 OAuth 로그인(카카오·네이버·구글·Apple 리다이렉트)
- Cloudflare Access 같은 추가 보호 **(결정: 그대로 연다)**
- 웹에서 DM·피드 쓰기, 일반 회원용 웹 로그인
- 동호회원이 아닌 ADMIN(외부 관리자 계정) **(결정)**
- USER→MEMBER 직접 승급(명부 연결이 꼭 필요하므로 지금처럼 승인 흐름으로만)
- 앱에서 웹 세션 강제 종료, 로그인한 기기 목록 **(제안: 웹의 "모든 기기에서 로그아웃"과 강등 시 자동 삭제로 충분)**
- 휴대폰 폭 레이아웃(768px 미만은 앱 운영진 메뉴를 쓰라는 안내만)
- 감사 로그 전반. 등급 변경 기록만 남긴다

## 3. 권한

| | 비로그인 | USER | MEMBER | ADMIN |
|---|---|---|---|---|
| 웹 로그인 코드 받기(앱) | X | X | X | O |
| 코드로 웹 세션 만들기 | 코드가 ADMIN 것일 때만 | | | |
| 관리자 웹 화면·API | X | X | X | O |
| 등급 변경(MEMBER↔ADMIN) | X | X | X | O |

- 권한 검사는 모두 API에서 한다. 웹은 `AUTH_FORBIDDEN`·`AUTH_REQUIRED`를 받으면 막는 화면이나 로그인 화면을 보여 줄 뿐이다.
- API는 역할을 토큰에 담지 않고 요청마다 DB에서 읽는다(`AuthInterceptor`). 그래서 승급·강등은 다음 요청부터 바로 적용된다.

## 4. 접근 방식 검토

### 4-1. 웹 로그인 **(결정: A)**

| | A. 앱에서 일회용 코드 받기 (**선택**) | B. 웹 소셜 로그인 리다이렉트 | C. 웹 QR을 앱으로 스캔해 승인 |
|---|---|---|---|
| 흐름 | 앱 운영진 메뉴 → 코드(60초) → 웹에 입력 | 제공자별 웹 OAuth | 웹이 QR을 띄우고 앱이 스캔·승인, 웹은 승인을 기다림 |
| 장점 | 새 소셜 키 없음, DM 일회용 티켓 구조 재사용, 로컬에서도 확인 가능, 가입 제공자와 무관 | 익숙함 | PC에서 가장 편함 |
| 단점 | 세션이 끝날 때마다 휴대폰 필요 | 제공자별 웹 앱 등록·키 필요(운영 키가 아직 없음), Apple로만 가입한 운영진은 못 씀, 서버 코드 가장 많음 | 카메라 권한·스캐너, 승인 대기 처리로 일이 큼 |

A를 고른 이유: 소셜 키 없이 지금 바로 만들고 확인할 수 있고, 로그인하려면 ADMIN으로 로그인된 휴대폰을 가지고 있어야 해서 2단계 인증에 가깝다. C는 나중에 A 위에 붙일 수 있다.

### 4-2. 관리자 웹 구조 **(결정: A)**

| | A. 브라우저가 같은 주소의 `/api`를 직접 부름 (**선택**) | B. Next.js 서버가 중간에서 대신 부름(BFF) | C. 별도 정적 관리자 앱 |
|---|---|---|---|
| 구조 | `/admin` 페이지는 클라이언트 컴포넌트, React Query가 `lib/api.ts`로 `/api` 호출, 쿠키는 브라우저가 붙임 | Route Handler·Server Action이 세션을 들고 Bearer로 API 호출 | `apps/admin`을 Vite로 빌드해 nginx가 서빙 |
| 장점 | 웹 규칙(`/api` 상대 경로, 서버 컴포넌트는 데이터 API를 안 부름)과 맞음. web 컨테이너 부담이 거의 없음. 인증이 API 한 곳 | 토큰이 브라우저에 없음 | web과 완전히 분리 |
| 단점 | API가 쿠키 인증과 CSRF 검사를 배워야 함 | 인증 로직이 두 곳, 웹 규칙 위반, web 메모리·경로 증가 | 앱·이미지·배포가 하나 더, 아키텍처 문서의 `apps/web/app/admin`과 어긋남 |

### 4-3. 화면 레이아웃 **(결정: A 밤벽 레일)**

시안 세 개(A 왼쪽 메뉴 + 큰 표, B 위쪽 메뉴 + 처리할 일 첫 화면, C 아이콘 레일 + 목록·상세) 중 A. 시안 파일은 `.superpowers/brainstorm/`(gitignore)에 있다.

## 5. 웹 로그인과 세션

### 5-1. 흐름

```
앱 (ADMIN, Bearer)                       API                             웹 /admin/login
운영진 메뉴 → "웹 로그인"  ── POST /web-login-codes ──▶ 코드 발급(메모리, 60초)
   K7Q2-MX4P (60초 남음)                                                 코드 입력
                                          ◀── POST /web-sessions {code} ──
                                          코드 소비 → web_sessions 행 생성
                                          Set-Cookie: tcn_admin=…        ──▶ /admin 으로 이동
```

### 5-2. 로그인 코드 **(제안)**

- `POST /api/v1/web-login-codes`, ADMIN만. 응답 `{ code, expiresAt }`.
- 8자, 헷갈리는 글자(0·O·1·I·L)를 뺀 대문자·숫자. 화면에는 `K7Q2-MX4P`처럼 4자씩 끊어 보여 주고, 입력은 하이픈·공백·소문자를 무시한다.
- 60초, 한 번 쓰면 지운다. 사용자당 살아 있는 코드는 1개(새로 받으면 이전 것 삭제).
- API 메모리에 둔다(`DmSocketTickets`와 같은 방식, 서버 한 대). API가 재시작되면 코드는 사라지고 다시 받으면 된다.
- 교환할 때 그 사용자가 여전히 활성 ADMIN인지 다시 확인한다.
- 교환 시도 제한: 접속 IP(nginx가 Cloudflare `CF-Connecting-IP`로 채운 `X-Real-IP`)당 1분에 10회. 넘으면 429. 코드 공간(31^8)과 60초 수명이면 추측은 사실상 불가능하고, 제한은 로그 소음을 줄이는 용도다. 구현은 `DmRateLimiter` 같은 메모리 슬라이딩 윈도우.

### 5-3. 세션 **(제안)**

- 교환에 성공하면 무작위 32바이트 값을 만들어 쿠키로 주고, DB `web_sessions`에는 SHA-256 해시만 저장한다.
- 쿠키 `tcn_admin`: `HttpOnly`, `Secure`(local 프로필만 끔), `SameSite=Strict`, `Path=/api`, `Max-Age` 30일. JS는 값을 읽지 못한다. 웹뷰 페이지(`/app/*`)·관리자 페이지 HTML 요청에는 실리지 않는다.
- 만료: 마지막 사용 후 7일 또는 만든 지 30일 중 먼저 오는 때. `last_used_at`은 1분에 한 번만 갱신한다(요청마다 쓰지 않음).
- 로그아웃: `DELETE /api/v1/web-sessions/current` → 이 세션 삭제, 쿠키 지움. 모든 기기: `DELETE /api/v1/web-sessions` → 내 세션 전부 삭제.
- 강등(ADMIN→MEMBER)·탈퇴 시 그 사용자의 세션을 모두 지운다. 요청마다 역할도 다시 보므로 지우기 전에도 ADMIN이 아니면 막힌다.
- 만료된 행 청소: 하루 한 번 `@Scheduled`(`app.scheduling.enabled` 아래).

### 5-4. API 인증 변경 **(제안)**

`AuthInterceptor`의 인증 순서:

1. `Authorization` 헤더가 있으면 지금과 같이 Bearer로만 처리한다(쿠키는 보지 않는다).
2. 헤더가 없고 `tcn_admin` 쿠키가 있으면 웹 세션으로 처리한다.
   - 세션이 없거나 만료됐거나 사용자가 활성 ADMIN이 아니면: 역할이 필요한 API는 401 `AUTH_REQUIRED`, `@PublicApi`는 **비로그인으로 통과**(쿠키 무시). 운영진이 같은 브라우저로 공개 공지 페이지를 볼 때 만료된 쿠키 때문에 공개 페이지가 깨지지 않게 하려는 것이다. 헤더가 있으면 401인 지금 규칙과 다르다는 점을 `.claude/rules/api.md`에 적는다.
   - 웹 세션 사용자는 항상 ADMIN이다. 그 밖의 역할은 웹 세션을 가질 수 없다.
3. 둘 다 없으면 지금과 같다.

**쿠키 세션이 통하는 범위 (제안, 설계자 판단):** 쿠키 세션은 관리자 웹이 쓰는 API에서만 통한다. 나머지 API에서 쿠키만 있으면 쿠키가 없는 것처럼 처리한다. 역할이 필요한 API는 401이 되고, `@PublicApi`는 비로그인으로 통과한다.

- 통하는 곳: `@RequireRole(Role.ADMIN)` 핸들러 전부, 그리고 `@AdminWebApi`를 붙인 핸들러(`GET /users/me`, `DELETE /web-sessions/current`, `DELETE /web-sessions`, 관리자 웹이 읽는 공개 조회 중 필요한 것).
- 막는 곳: `@BearerOnly`를 붙인 ADMIN 핸들러. 우선 `POST /web-login-codes` 하나다. 웹 세션이 스스로 새 코드를 받아 세션을 계속 늘리면, "휴대폰이 있어야 로그인"이라는 성질과 30일 최대 수명이 무너지기 때문이다.
- 그래서 웹 세션으로는 탈퇴(`DELETE /users/me`)·DM·피드 쓰기를 할 수 없다.
- 테스트: 대표 USER API(DM 보내기, 탈퇴, 웹 로그인 코드 발급)가 쿠키만으로는 401인지 확인한다.

### 5-5. CSRF **(제안)**

`SameSite=Strict`에 더해, 쿠키로 인증된 `GET`·`HEAD`·`OPTIONS`가 아닌 요청은 아래 두 가지를 모두 만족해야 한다. 아니면 403 `AUTH_CSRF_REJECTED`.

- `X-Admin-Web: 1` 헤더가 있다(다른 사이트의 폼·단순 요청은 커스텀 헤더를 못 붙이고, 같은 출처가 아니면 CORS가 막는다. API는 CORS를 열지 않는다).
- `Origin` 헤더가 있고, 그 값이 다음 둘 중 하나와 맞는다.
  - 요청의 `Host`로 만든 `https://<Host>`. 운영에서는 nginx가 `Host $host`를 그대로 넘기므로 새 환경변수가 필요 없다.
  - 설정값 `app.admin-web.extra-allowed-origins`에 적힌 출처. 기본은 비어 있고, `application-local.yml`에만 `http://localhost:3000`을 넣는다. 로컬 웹 개발 서버의 rewrite(Next 16 `proxy-request.js`, `changeOrigin: true`)는 API로 넘길 때 `Host`를 `localhost:8080`으로 바꾸므로, 첫째 조건만으로는 로컬에서 모든 쓰기가 막힌다(검토에서 확인). 이 값은 환경변수가 아닌 프로필 파일 설정이다. `X-Forwarded-Host`는 믿지 않는다.

코드 교환(`POST /web-sessions`)은 쿠키가 없는 요청이지만 같은 두 조건을 건다(로그인 CSRF 방지).

### 5-6. 로컬·운영 확인 **(제안)**

- 로컬: 시드 ADMIN 계정으로 코드를 받는다. 앱을 띄우기 어려울 때를 위해 **local 프로필에서만 뜨는** `POST /api/v1/dev/web-login-codes?userId=` 를 둔다(`@Profile("local")`). prod·worker 프로필에서 이 빈이 없음을 테스트로 확인한다. 로컬 ADMIN 시드 방법(기존 시드가 있으면 그것)은 빌더가 정한다.
- 웹 개발 서버는 `/api`를 rewrite로 API에 넘기므로 쿠키가 `localhost:3000`의 `/api`에 붙는다.
- 운영: 운영 소셜 로그인 키가 아직 비어 있어 운영 앱 로그인이 안 되므로, 운영 확인은 키를 채운 뒤에 한다(`deploy/README.md` 8장). 첫 ADMIN은 지금처럼 DB에서 직접 지정하고, 그 뒤로는 웹에서 지정한다.

## 6. 등급 변경과 운영진 관리 **(결정: 규칙, 제안: 세부)**

- `PUT /api/v1/users/{userId}/role` `{ role: "ADMIN" | "MEMBER" }`, ADMIN만.
  - MEMBER → ADMIN: 대상이 활성이고 MEMBER이며 명부에 연결돼 있어야 한다.
  - ADMIN → MEMBER: 자기 자신은 안 된다. 강등 뒤 ADMIN이 한 명도 남지 않으면 안 된다. 강등 대상의 웹 세션을 모두 지운다.
  - 같은 역할로 바꾸기, USER 대상, 탈퇴자는 각각 에러(아래 표).
- 동시성: 두 운영진이 서로를 동시에 강등하면 0명이 될 수 있다. 활성 ADMIN 행 전부를 id 오름차순으로 `FOR UPDATE` 잠근 뒤 센다(잠금 순서 규칙: users 먼저). 실제 DB 경합 테스트를 하나 둔다.
- MEMBER → USER(자격 해제)는 지금 `DELETE /api/v1/members/{userId}` 그대로다. 이 API는 MEMBER만 받으므로 ADMIN을 내보내려면 먼저 MEMBER로 강등한다.
- 마지막 ADMIN의 탈퇴 **(결정: 막는다)**: 활성 ADMIN이 본인 한 명뿐이면 탈퇴를 409 `USER_WITHDRAW_LAST_ADMIN`으로 거절한다. 판정은 등급 변경과 같은 잠금(활성 ADMIN 행 전부 id 오름차순 `FOR UPDATE`)으로 `UserService.withdraw` 트랜잭션 안에서 한다. `AccountWithdrawalService`가 Apple 토큰 폐기 같은 외부 호출을 하기 **전에** 같은 조건을 먼저 확인해, 탈퇴는 거절됐는데 Apple 연결만 끊기는 일이 없게 한다(잠금 안의 확인이 최종 판정). 앱 탈퇴 화면은 이 에러의 `message`를 그대로 보여 준다. 동시 강등과 탈퇴가 겹치는 경우도 실제 DB 경합 테스트에 넣는다.
- 기록: `role_change_logs`에 누가·누구를·무엇에서 무엇으로·언제를 남긴다. `GET /api/v1/role-changes?page&size`(최신순).
- 운영진 화면: 활성 ADMIN 목록(`GET /api/v1/members?role=ADMIN`)과 등급 변경 기록. 승급은 회원 표에서 골라서 한다.
- 승급된 사람은 앱이 다시 앞으로 올 때(`hooks/use-sync-me.ts`) 운영진 메뉴가 생기고, 거기서 웹 로그인 코드를 받는다.

## 7. 웹 전용 기능 API **(제안)**

### 7-1. 회원 큰 표

기존 `GET /api/v1/members`를 넓힌다(앱은 새 필드를 무시한다).

- 쿼리: `q`(앱·소모임 닉네임 부분 일치), `role`(MEMBER·ADMIN, 없으면 둘 다), `period`(`MONTH`·`QUARTER`·`YEAR`·`ALL`, 기본 `QUARTER`, 한국 시간 기준 이번 달·분기·연도), `sort`(`nickname`·`joinedAt`·`attendanceRate`·`penaltyTotal`·`penaltyRecent`, `,asc|desc`), `page`, `size`(최대 100).
- 응답 항목에 추가: `joinedAt`(앱 가입 시각 `users.created_at`, **결정**), `attendance: { attended, total, rate }`(참석률 정의는 `architecture.md` 8장 그대로, `total`이 0이면 `rate` null), `penalties: { total, recent }`(취소되지 않은 기록, 최근 3개월).
- 500명 규모라 요청 때 SQL로 집계한다. 정렬도 SQL에서 한다(페이지를 넘어 정렬해야 하므로).

### 7-2. 노쇼 일괄 표시

- `PUT /api/v1/meetups/{id}/attendances` `{ attendanceIds: [..], result: "ATTENDED" | "EXCUSED" | "NO_SHOW" }`, ADMIN만, 최대 100개.
- 한 트랜잭션, 전부 되거나 전부 안 된다. 모든 id가 그 벙의 참석 기록이어야 한다(아니면 404).
- 블랙리스트 생성·취소는 지금 단건 보정(`PUT /api/v1/attendances/{id}`)과 같은 서비스 로직을 탄다. 결과 이름은 기존 `AttendanceResult` enum을 따른다.

### 7-3. 명부

- CSV 업로드: 기존 `POST /api/v1/roster-members/import`(multipart, 5,000행) 그대로. 웹은 결과(추가·건너뜀·오류 행)를 표로 보여 준다. nginx `client_max_body_size 2m`와 API multipart 1MB 한도 안에서 쓴다(5,000행 닉네임 CSV는 1MB보다 훨씬 작다).
- 검색: 기존 `GET /api/v1/roster-members` 그대로.
- 메모 수정: `PATCH /api/v1/roster-members/{id}` `{ note }`. 소모임 닉네임 수정은 하지 않는다.
- `deploy/scripts/import-roster.sh`는 남겨 둔다(웹이 안 될 때 비상용).

### 7-4. 처리할 일 첫 화면

새 API 없이 기존 목록 API로 센다.

- 페이지 응답은 `totalElements`로 센다: 승인 대기(`membership-requests?status=PENDING&size=1`), 답하지 않은 문의(`inquiries?status=OPEN&size=1`), 신고 대상(`report-targets?size=1`).
- 최근 끝난 벙은 `meetups?from&to`로 받는다. 이 API는 페이지가 아니라 목록을 돌려주고, `from`·`to`는 날짜다. 그래서 지난 7일 날짜 범위를 받은 뒤, 웹에서 종료 시각이 지났고 취소되지 않은 것만 거른다. "보정이 필요한 벙"은 서버가 따로 표시하지 않으므로 "최근 끝난 벙"으로 보여 주고 바로 참석 화면으로 잇는다.

### 7-5. 새 API 목록

| 메서드·경로 | 권한 | 내용 |
|---|---|---|
| `POST /api/v1/web-login-codes` | ADMIN(Bearer) | `{ code, expiresAt, expiresInSeconds }` 201 (`expiresInSeconds`는 08에서 추가) |
| `POST /api/v1/web-sessions` | 공개 + CSRF 조건 | `{ code }` → 201, 쿠키, `{ user }` |
| `DELETE /api/v1/web-sessions/current` | ADMIN(쿠키) | 204, 쿠키 지움 |
| `DELETE /api/v1/web-sessions` | ADMIN | 내 세션 전부 삭제 204 |
| `POST /api/v1/dev/web-login-codes?userId=` | local 프로필만 | 개발용 |
| `PUT /api/v1/users/{userId}/role` | ADMIN | 6장 |
| `GET /api/v1/role-changes` | ADMIN | 6장 |
| `GET /api/v1/members` (확장) | ADMIN | 7-1 |
| `PUT /api/v1/meetups/{id}/attendances` | ADMIN | 7-2 |
| `PATCH /api/v1/roster-members/{id}` | ADMIN | 7-3 |

관리자 웹이 읽는 기존 API에 `@AdminWebApi`를 붙인 것: `GET /api/v1/meetups`(06에서 붙임), `GET /api/v1/meetups/{id}`(08). 07 회원 화면이 부르는 API는 모두 `@RequireRole(Role.ADMIN)`이라 쿠키가 통해 더 붙인 것이 없다.

에러 코드(추가 8개, `api-conventions` 스킬 표에도 넣는다):

| 코드 | 상태 | 메시지 |
|---|---|---|
| `AUTH_WEB_CODE_INVALID` | 400 | 코드가 맞지 않거나 시간이 지났어요. 앱에서 새 코드를 받아 주세요. |
| `AUTH_WEB_CODE_RATE_LIMITED` | 429 | 코드를 너무 여러 번 입력했어요. 1분 뒤 다시 해 주세요. |
| `AUTH_CSRF_REJECTED` | 403 | 요청을 확인하지 못했어요. 페이지를 새로 고친 뒤 다시 해 주세요. |
| `USER_ROLE_SELF` | 400 | 자기 자신의 등급은 바꿀 수 없어요. |
| `USER_ROLE_LAST_ADMIN` | 409 | 운영진이 한 명은 있어야 해요. |
| `USER_ROLE_NOT_MEMBER` | 409 | 명부에 연결된 동호회원만 운영진이 될 수 있어요. |
| `USER_ROLE_UNCHANGED` | 409 | 이미 그 등급이에요. |
| `USER_WITHDRAW_LAST_ADMIN` | 409 | 운영진이 한 명은 있어야 해요. 다른 회원을 운영진으로 지정한 뒤 탈퇴해 주세요. |

08에서 공통 에러 코드 `COMMON_CONFLICT_RETRY`(409, "다른 처리와 겹쳤어요. 잠시 뒤 다시 시도해 주세요.")를 더했다(아래 "계획 08에서 정한 것").

## 8. 데이터 (제안, Flyway `V17__admin_web.sql`)

```
web_sessions
  id, user_id → users, token_hash CHAR(64) UNIQUE, created_at, last_used_at   -- 만료는 두 시각으로 계산
  INDEX(user_id)

role_change_logs
  id, actor_user_id → users, target_user_id → users,
  from_role ENUM(USER, MEMBER, ADMIN), to_role ENUM(...), created_at
  INDEX(created_at)
```

- 로그인 코드는 메모리라 테이블이 없다.
- `web_sessions`에는 IP·브라우저 정보를 저장하지 않는다.
- 탈퇴(`UserWithdrawnEvent` 리스너): `web_sessions` 삭제. `role_change_logs`는 회원 번호만 가리키므로 남긴다(탈퇴자 닉네임은 이미 지워진다). `apps/web/content/privacy.ts`에 "운영진 웹 로그인 세션(탈퇴·로그아웃·만료 시 삭제)"과 "운영진 등급 변경 기록"을 적는다.

## 9. 웹 (apps/web)

### 9-1. 경로 **(제안)**

| 경로 | 화면 | 앱 대응 |
|---|---|---|
| `/admin/login` | 코드 입력 | — |
| `/admin` | 처리할 일 | `admin/index` |
| `/admin/members` | 회원 큰 표, 고르면 승급·강등·자격 해제 | `admin/members` |
| `/admin/requests` | 승인 대기, 일괄 승인, 명부 후보 고르기, 거절 | `admin/requests` |
| `/admin/roster` | 명부 검색·메모, CSV 업로드와 결과 | (스크립트) |
| `/admin/penalties`, `/admin/penalties/[rosterId]` | 블랙리스트 | `admin/penalties` |
| `/admin/meetups` | 벙 목록(월별) | — (앱은 벙 탭 일정에서 들어감) |
| `/admin/meetups/new`, `/[id]/edit`, `/[id]/copy` | 벙 개설·수정·복제 | 같음 |
| `/admin/meetups/[id]` | 신청자(확정·대기·취소), 내보내기, 늦은 취소 기록, 참석 보정·일괄 표시 | `admin/meetups/[id]/applications` |
| `/admin/notices`, `/new`, `/[id]` | 공지 목록·작성·수정·삭제(마크다운 미리보기는 `components/notice/Markdown.tsx`) | 같음 |
| `/admin/inquiries`, `/[id]` | 문의·답변 | 같음 |
| `/admin/reports` | 신고 목록·숨김·복원·기각 | `admin/reports` |
| `/admin/admins` | 운영진 목록, 등급 변경 기록 | — |
| `/admin/settings` | 앱 설정(소모임 링크) | — |

### 9-2. 구조 **(제안)**

- `app/admin/layout.tsx`: 레일(왼쪽 메뉴)과 본문 틀. 로그인 확인은 클라이언트에서 `GET /api/v1/users/me`로 한다. 401이면 `/admin/login?next=`로, ADMIN이 아니면 막는 화면. 쿠키가 `Path=/api`라 Next.js 서버는 세션을 모른다(서버에서 검사하지 않는다).
- `lib/api.ts`를 넓혀 메서드·본문·multipart를 받게 하고, 관리자 호출에는 `X-Admin-Web: 1`을 붙인다. 공개 페이지 호출은 지금 그대로. 401은 로그인 화면으로 보내는 처리를 한 곳(QueryClient 전역 오류 처리)에 둔다.
- 응답 타입은 `types/api/`에 백엔드 DTO 이름으로. 앱 `apps/mobile/types/api/`와 같은 이름을 쓴다(복사, 공유 패키지는 만들지 않는다).
- 날짜·시각은 `lib/kst.ts`로만. 벙 시각 입력은 한국 시간 기준 날짜·시각 입력 두 칸.
- `next.config.ts`: `/admin/:path*`에 `X-Robots-Tag: noindex`, `Cache-Control: no-store`. 기존 CSP(`frame-ancestors 'none'`) 유지.
- 서버 메모리: 관리자 페이지는 정적 셸 + 클라이언트 조회라 web 서버 메모리는 거의 늘지 않는다. 배포 뒤 `docker stats`로 256MB 안인지 확인한다.

### 9-3. 화면 디자인 **(결정: A 레이아웃, 제안: 세부)**

```
┌───────────────┬──────────────────────────────────────────────────┐
│ ● 벽헤는밤 운영 │  회원 438명                [이번 달|분기|올해|전체] │
│               │  ┌──┬────────┬──────┬────┬─────────┬──────┬────┐ │
│ 처리할 일       │  │☐ │앱 닉네임 │소모임 │등급 │참석률     │블랙  │가입 │ │
│ 동호회원        │  │☑ │크림프장인│크림프 │동호 │68.8% 11/16│1 / 0 │11.25│ │
│  회원      ●  │  │☐ │슬랩요정  │슬랩   │동호 │43.7% 7/16 │4 / 2 │11.25│ │
│  승인 대기  12 │  └──┴────────┴──────┴────┴─────────┴──────┴────┘ │
│  명부          │                                                  │
│  블랙리스트     │  ┌──────────────────────────────────────────────┐ │
│ 운영           │  │ 2명 골랐어요          [자격 해제] [운영진으로 승급] │ │
│  벙 · 공지 …   │  └──────────────────────────────────────────────┘ │
└───────────────┴──────────────────────────────────────────────────┘
```

- 색·글꼴: `app/globals.css` 변수(밤벽 남색 `#101A2E`·`#18243D`, 초크 `#EEF2F8`, 홀드 노랑 `#FFC83D`)와 Pretendard. 레일은 `#101A2E`, 본문은 초크. 시스템 어두운 모드를 따른다. `danger` 색을 앱 `theme.ts`와 같은 값으로 `globals.css`에 추가한다.
- 기억에 남는 한 가지: 앱의 홀드 모양(`.hold`). 레일의 지금 위치 표시, 처리할 일 건수 배지에 쓴다.
- 숫자 열은 `tabular-nums`. 회원 표의 블랙리스트 최근 3개월이 1 이상이면 `danger` 배지.
- 표: 서버 정렬·페이지(페이지 크기 50), 머리글 클릭 정렬, 검색은 입력 멈춘 뒤 300ms. 새 표 라이브러리는 넣지 않고 `components/ui/DataTable`을 만든다(정렬·선택·빈 상태·로딩 줄).
- 고르기: 줄 체크 → 아래 일괄 작업 막대가 올라옴. 되돌리기 어려운 동작(강등, 자격 해제, 노쇼 표시, 벙 취소, 공지 삭제)은 확인 대화상자를 거친다(대상 이름과 결과를 적는다).
- 폭: 1024px 이상은 위 그림, 768~1023px은 레일을 아이콘만, 768px 미만은 "PC나 태블릿에서 열어 주세요. 휴대폰에서는 앱 운영진 메뉴를 쓰세요." 안내.
- 움직임(사용자 선호: 많이, 화면 작업 디자인 스킬 사용): `motion`(`motion/react`)을 새로 넣는다. 레일 위치 표시가 메뉴 사이를 미끄러짐(`layoutId`), 표 줄이 차례로 들어옴, 일괄 작업 막대가 아래에서 올라옴, 확인 대화상자·토스트, 숫자 배지 바뀜. `transform`·`opacity`만 쓰고 `prefers-reduced-motion`이면 끝 상태로. `.claude/rules/web.md`의 "애니메이션은 CSS만" 문구를 "transform·opacity만, 관리자 화면은 motion 허용"으로 고친다.
- 접근성: 표는 `<table>`, 고르기는 `<input type="checkbox">`, 정렬 머리글은 `<button>`과 `aria-sort`. 키보드 초점 보임. 텍스트 대비 WCAG AA.
- 상태: 처음 로딩은 줄 모양 자리 표시, 빈 상태는 다음 할 일 안내(예: "승인할 신청이 없어요"), 오류는 `error.message` 그대로와 다시 시도.

## 10. 앱 (apps/mobile)

- `app/admin/web-login.tsx`: 운영진 메뉴(`admin/index`)에 "웹 로그인" 항목. 들어가면 코드를 받아 크게 보여 주고 60초 카운트다운, 끝나면 "새 코드 받기". 화면을 떠나면 더 받지 않는다. `AdminScreen`·`useAdminMutation` 규칙을 따른다.
- 안내 문구: "PC에서 관리자 웹 주소를 열고 이 코드를 넣으세요." 주소는 `EXPO_PUBLIC_WEB_URL`(비면 API 주소) + `/admin`으로 보여 준다.
- 탈퇴 화면: `USER_WITHDRAW_LAST_ADMIN`을 받으면 `message`를 보여 주고 탈퇴를 끝내지 않는다(지금 오류 표시 방식을 확인해 맞춘다).
- 네이티브 변경 없음 → EAS Update로 나갈 수 있다.
- `docs/architecture.md` 9장 화면 표에 이 화면을 넣는다(모바일 규칙: 표부터 고친다).

## 11. 배포 **(제안)**

- web 컨테이너에 그대로 넣는다. 새 컨테이너·환경변수 없음. `mem_limit: 256m` 유지.
- nginx: 바꿀 것 없음. `/admin`은 이미 `location /`로 web에 가고 `/api/`는 API로 간다. 쿠키는 `/api`에만 붙는다.
- Cloudflare Tunnel: 바꿀 것 없음. Cloudflare Access 두지 않음 **(결정)**.
- API: `-Xmx512m` 그대로. 세션 조회는 요청마다 `web_sessions` 해시 유니크 조회 1번이다.
- 배포 뒤 확인: 운영 로그인 코드 교환·쿠키 속성(`Secure`·`SameSite`·`Path`), 다른 출처에서의 POST가 403인지, web 메모리, 운영 flyway V17 validate.

## 12. 문서 변경

- `docs/architecture.md`: 6장 ADMIN 지정("관리자 웹에서"), 명부 CSV(웹 업로드), 9장 화면 표(관리자 웹 경로 요약, 앱 웹 로그인 화면), 10장 `web_sessions`·`role_change_logs`.
- `api-conventions` 스킬: 에러 코드 8개.
- `.claude/rules/api.md`: 쿠키 세션 인증 순서와 `@PublicApi`에서 무효 쿠키를 무시하는 예외, CSRF 조건.
- `.claude/rules/web.md`: 관리자 호출 규칙(`X-Admin-Web`), motion 허용.
- `apps/web/content/privacy.ts`·`docs/content-todo.md`: 8장 항목.
- `deploy/README.md`: 관리자 웹 주소와 첫 ADMIN 지정 절차.

## 13. 테스트 (제안)

- api: 코드 발급 권한·1회성·만료·사용자당 1개, 교환 시 ADMIN 재확인, 시도 제한, 쿠키 속성, 쿠키 세션 만료(유휴 7일·최대 30일), `@PublicApi`에서 무효 쿠키 무시, Bearer가 있으면 쿠키 무시, CSRF(헤더 없음·Origin 다름·GET 통과), 등급 변경 규칙 전부, 마지막 ADMIN 동시 강등·강등과 탈퇴 겹침 실제 DB 경합 테스트, 마지막 ADMIN 탈퇴 거절과 Apple 폐기 미호출, 강등·탈퇴 시 세션 삭제, 회원 표 집계·정렬·기간 경계(한국 시간), 일괄 보정의 원자성과 블랙리스트 생성·취소, dev 코드 API가 prod에 없음.
- web(Vitest): `lib/api.ts` 헤더·401 처리, 로그인 화면(입력 정규화·오류), 레이아웃 가드, `DataTable` 정렬·선택·일괄 막대, 등급 변경 확인 흐름.
- mobile(jest): 웹 로그인 화면 카운트다운·새 코드·떠나면 멈춤, 탈퇴 화면이 `USER_WITHDRAW_LAST_ADMIN` 메시지를 보여 줌.
- 브라우저 확인: 로컬에서 코드 로그인 → 회원 표 → 승급 → 앱 메뉴 생김, 노쇼 일괄 표시, CSV 업로드, 어두운 모드, 1024·800·700px 폭.

## 14. 계획 나누기 (제안)

DM처럼 여러 계획으로 나눈다. 3단계 DM이 01~04를 썼으므로 관리자 웹은 05~08이다.

1. **05 API**: V17, 로그인 코드·세션·쿠키 인증·CSRF, dev 코드 API, 등급 변경·기록, 마지막 ADMIN 탈퇴 막기, 회원 표 확장, 일괄 보정, 명부 메모, 탈퇴 연동, 에러 코드·문서.
2. **06 웹 기반 + 앱 코드 화면**: 디자인 토큰·레일·`DataTable`·일괄 막대·확인 대화상자, `lib/api.ts` 확장, 로그인 화면·가드, 처리할 일, 앱 `admin/web-login`.
3. **07 웹 회원 화면**: 회원 표·등급 변경, 운영진, 승인 대기, 명부·CSV, 블랙리스트.
4. **08 웹 운영 화면**: 벙 목록·개설·수정·복제·취소, 신청자·참석 보정·일괄 표시, 공지, 문의, 신고, 앱 설정, 배포 문서.

05가 끝나야 06~08이 진짜 API로 확인된다. 06 안에서 디자인(시안 확정 → 토큰·공통 컴포넌트)을 먼저 하고, DM 앱 때처럼 별도 디자인 계획 문서를 둘지는 계획 단계에서 정한다.

## 15. 빌더에게 맡기는 것

- 패키지 구조(`auth` 안에 둘지 `adminweb` 같은 새 패키지로 나눌지), 엔티티·쿼리 세부
- 코드·시도 제한의 메모리 자료구조, 세션 해시 비교 방식
- 회원 표 집계 SQL과 정렬 구현(네이티브 쿼리·프로젝션 등)
- 로컬 ADMIN 시드 방법
- 웹 화면의 세부 배치와 애니메이션 값(화면 작업 디자인 스킬 사용), 확인 대화상자·토스트 구현
- 계획 05~08의 작업 순서와 쪼개기

### 계획 08에서 정한 것

- 잠금 충돌(교착·잠금 대기 초과, `PessimisticLockingFailureException`과 그 원인을 가진 예외)은 `GlobalExceptionHandler`가 409 `COMMON_CONFLICT_RETRY`로 응답하고 warn 로그를 남긴다(설계 결정 A). DB가 한쪽만 롤백하므로 데이터는 맞다. 자동 재시도는 하지 않는다(두 번 쓰일 수 있는 경로가 섞여 있음).
- `GET /api/v1/meetups/{id}`에 `@AdminWebApi`를 붙여 관리자 웹 쿠키로 벙 상세를 읽는다. 웹 전용 빈 3개(`WebSessionCookies`·`AdminWebCsrfGuard`·`WebLoginRateLimiter`)는 `@ConditionalOnWebApplication(SERVLET)`로 서블릿 앱에만 등록한다.
- 웹 로그인 코드 응답에 `expiresInSeconds`를 더해, 앱은 고정 상수 대신 이 값으로 받은 시각부터 센다(기기 시계가 틀려도 됨).
- 벙 시각은 운영진 PC의 시간대와 상관없이 서울 시각으로 보내고 보인다(`2026-12-05` + `19:30` → `2026-12-05T19:30:00+09:00`, 종료가 시작보다 이르거나 같으면 다음 날). 웹은 `lib/kst.ts`로만 변환한다.
- 만드는 요청(벙 개설·복제, 공지 작성)이 응답 없이 끝나면 다시 보내지 않게 "이미 올라갔을 수 있어요. 목록을 새로고침해 확인한 뒤 다시 해 주세요."를 보인다(앱 `createErrorMessage`와 같은 뜻).
- 벙 단계(다가옴·진행 중·끝남·취소)에 따른 버튼과 신청자 줄 작업, 신고 조치 종류·문구는 앱 화면을 출처로 같은 규칙을 옮긴다. 최종 판정은 API가 하고, 409면 API 메시지를 보이고 다시 받는다. 신청자 줄 작업의 실패 알림은 앱처럼 "{소모임 닉네임}: {메시지}"로 한다.
- 표 페이지 크기는 50, 신고 목록만 20(카드가 큼). 서버 정렬이 없는 표에는 정렬 머리글을 두지 않는다.
- 신청자 "내보내기"는 신청에서 내보내는 동작(`POST /meetup-applications/{id}/remove`)이다. 신청자 CSV 파일 내보내기는 만들지 않는다(API·설계에 없음).
- 운영 서버에서의 확인은 소셜 로그인 키를 채운 뒤에 `deploy/README.md` 1-6 "배포 뒤 확인" 목록으로 한다. 08에서 새 환경변수·컨테이너는 없다.
