# 3단계-05 관리자 웹 API 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 운영진이 앱에서 받은 일회용 코드로 웹 세션(httpOnly 쿠키)을 만들고, 그 세션으로 관리자 API를 부를 수 있게 한다. 웹 전용 기능 API(등급 변경·기록, 회원 표 통계, 참석 일괄 보정, 명부 메모)와 마지막 운영진 탈퇴 막기를 더한다. 웹·앱 화면은 다음 계획에서 한다.

**Architecture:**
- 로그인 코드는 API 메모리(`WebLoginCodes`, `DmSocketTickets`와 같은 방식), 세션은 DB `web_sessions`(SHA-256 해시)다. 새 패키지 `com.theclimbingnight.auth.websession`에 둔다.
- `AuthInterceptor`가 Bearer 다음으로 `tcn_admin` 쿠키를 본다. 쿠키 세션은 ADMIN API(`@RequireRole(ADMIN)`)와 `@AdminWebApi` 핸들러에서만 통하고, `@BearerOnly`에서는 통하지 않는다. 쿠키로 인증된 쓰기 요청은 `AdminWebCsrfGuard`를 통과해야 한다.
- 등급 변경과 탈퇴는 같은 잠금(활성 ADMIN 행 + 대상 행을 id 오름차순 `FOR UPDATE`)으로 운영진 수를 판정한다.

**Tech Stack:** Spring Boot 4.1.2 / Java 17 / JPA / Flyway(V17), 테스트 DB H2(MySQL 모드) / MySQL 8.4(운영).

**Spec:** `docs/superpowers/specs/2026-12-02-phase3-admin-web-design.md` (3·5·6·7·8장, 11·12장의 API 부분). 규약은 `.claude/rules/{api,testing}.md`와 `api-conventions` 스킬.

**이 계획에 없는 것:** 웹 화면(3단계-06~08), 앱 웹 로그인 화면·탈퇴 화면 메시지(3단계-06), nginx·compose 변경(없음).

**전체 순서:** 05 API → 06 웹 기반·로그인·처리할 일 + 앱 웹 로그인 화면 → 07 웹 회원 화면 → 08 웹 운영 화면. 05만 배포되면 API만 올라가고 쓰는 화면은 없다. 단, 마지막 운영진 탈퇴 거절은 05부터 앱에 보인다(앱은 지금 `error.message`를 그대로 띄우는지 06에서 확인·보완).

## 작업 방식

- 브랜치: 지금의 `docs/admin-web-design`(`dev`에서 땀)을 `feat/admin-web-api`로 이름을 바꿔 쓴다. 첫 커밋에 설계 문서와 이 계획을 넣는다(`Docs : 관리자 웹 설계와 API 구현 계획 추가`).
- 커밋 전에 `.gitmessage.txt`를 읽는다. 메시지 끝에 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- 코드 태스크 순서: 실패하는 테스트 → 실패 확인 → 구현 → `./gradlew test` → 커밋. 결과는 `apps/api/build/test-results/test/*.xml`로 센다(context-mode가 막으면 `ctx_execute`).
- 테스트 이름은 행동을 서술하는 한국어(`마지막_운영진은_탈퇴할_수_없다`). given / when / then 주석.
- 리뷰 강도는 `medium`을 제안한다. 근거: 인증 경로(`AuthInterceptor`)와 탈퇴 경로가 바뀌고, 쿠키·CSRF 실수는 테스트에 잘 안 드러난다. 실행 전에 승인받는다.

## 설계 문서와 달라지는 점 (계획에서 정함)

- **등급 변경 API로는 마지막 운영진이 생기지 않는다.** 호출자는 ADMIN이고 자기 자신은 못 바꾸므로, 남을 강등해도 호출자가 남는다. 대신 잠금 안에서 **호출자가 여전히 활성 ADMIN인지** 다시 본다(A가 B를, B가 A를 동시에 강등하면 뒤에 도는 쪽이 403 `AUTH_FORBIDDEN`). `USER_ROLE_LAST_ADMIN` 검사는 방어용으로 남긴다.
- **참석률 분모는 모든 회원이 같다.** 기존 정의(`MeetupRepository.countHeld`)는 기간 안의 열린·기록 끝난 벙 수다. 그래서 `attendanceRate` 정렬은 참석 횟수 정렬과 같다. 응답은 `attendance: { attended, total, rate }`(`rate`는 소수 첫째 자리 `BigDecimal`, `total` 0이면 null, 기존 `AttendanceRateService`와 같은 반올림).
- **회원 표 기간 `ALL`**은 `AttendanceRateService`의 `MIN_DATE`~`MAX_DATE`(2000-01-01~2100-12-31) 범위다.
- **`web_sessions.expires_at` 컬럼을 두지 않는다.** 만료는 `last_used_at`(유휴 7일)과 `created_at`(최대 30일)로 계산한다. 설계 8장의 `expires_at`은 이 계획에서 뺀다.
- **세션 응답**: `POST /web-sessions`는 `GET /users/me`와 같은 `UserResponse`를 돌려준다.

## Global Constraints

- 로그인 코드: 8자, 글자 집합 `23456789ABCDEFGHJKMNPQRSTUVWXYZ`(31자), `SecureRandom`. 수명 60초, 한 번 쓰면 삭제, 사용자당 살아 있는 코드 1개(새로 받으면 이전 것 삭제). 입력은 `-`·공백 제거, 대문자로 바꾼 뒤 비교.
- 코드 교환 시도: IP당 60초에 10회. IP는 `X-Real-IP` 헤더, 없으면 `request.getRemoteAddr()`. 넘으면 429 `AUTH_WEB_CODE_RATE_LIMITED`. 시도 제한은 코드가 맞든 틀리든 센다.
- 세션 토큰: 32바이트 `SecureRandom` → base64url(패딩 없음). DB에는 SHA-256 소문자 hex 64자.
- 쿠키: 이름 `tcn_admin`, `Path=/api`, `HttpOnly`, `SameSite=Strict`, `Secure`는 `app.admin-web.cookie-secure`(기본 true, `application-local.yml`만 false), `Max-Age` 2592000(30일). 지울 때 같은 속성에 `Max-Age=0`.
- 세션 만료: `last_used_at + 7일` 또는 `created_at + 30일` 중 먼저(그 시각 이후면 무효). `last_used_at`은 마지막 갱신에서 1분 넘게 지났을 때만 갱신.
- CSRF(쿠키 인증된 `GET`·`HEAD`·`OPTIONS` 외 요청, 그리고 `POST /web-sessions`): `X-Admin-Web` 헤더 값이 정확히 `1`, 그리고 `Origin`이 `https://` + `Host` 헤더 값이거나 `app.admin-web.extra-allowed-origins` 목록(기본 빈 목록, local에만 `http://localhost:3000`)에 있음. 아니면 403 `AUTH_CSRF_REJECTED`. `X-Forwarded-Host`는 보지 않는다.
- 새 환경변수 없음. 새 설정은 `application.yml`·`application-local.yml`의 프로필 값뿐이다.
- 등급 변경 `role`은 `ADMIN`·`MEMBER`만(그 밖은 400 `COMMON_VALIDATION_FAILED`).
- 일괄 보정 `attendanceIds`: 1~100개, 중복 제거 뒤 처리.
- 명부 메모: `strip()` 뒤 0~200자(빈 값이면 null로 저장). 기존 `roster_members.note` 컬럼 길이가 200보다 짧으면 그 길이를 따른다.
- 회원 표: `size` 1~100(기본 20, 웹은 50을 보냄), `page` 0~10000.
- 에러 코드 8개(설계 7-5 표 그대로, 메시지 글자 그대로): `AUTH_WEB_CODE_INVALID` 400, `AUTH_WEB_CODE_RATE_LIMITED` 429, `AUTH_CSRF_REJECTED` 403, `USER_ROLE_SELF` 400, `USER_ROLE_LAST_ADMIN` 409, `USER_ROLE_NOT_MEMBER` 409, `USER_ROLE_UNCHANGED` 409, `USER_WITHDRAW_LAST_ADMIN` 409.
- 서비스: 클래스에 `@Transactional(readOnly = true)`, 쓰기 메서드만 `@Transactional`. `ServiceTransactionConventionTest.PACKAGES`에 새 패키지를 넣는다.
- 시간은 `Clock`, 난수는 `SecureRandom` 빈.

## Review Focus

1. **운영진이 같은 브라우저로 공개 공지 페이지(`/app/notices`)를 보는데 쿠키가 만료됨** → 공지 API(`@PublicApi`)가 401이 아니라 비로그인으로 동작해야 한다 → Task 4 `만료된_쿠키로_공개_API를_부르면_비로그인으로_통과한다`.
2. **웹 세션으로 웹 로그인 코드를 다시 받기** → 401이어야 한다(휴대폰 없이 세션을 늘리지 못하게) → Task 4 `쿠키만으로는_웹_로그인_코드를_받을_수_없다`.
3. **앱(Bearer)과 웹 쿠키가 동시에 실린 요청**(같은 기기 WebView 등) → Bearer만 보고 CSRF 검사도 하지 않는다 → Task 4 `Bearer가_있으면_쿠키는_보지_않는다`.
4. **로컬 개발 서버 경유 쓰기 요청**(`Host: localhost:8080`, `Origin: http://localhost:3000`) → local 설정이면 통과, 기본 설정이면 403 → Task 4 `추가_허용_출처면_Host와_달라도_통과한다`.
5. **강등과 탈퇴가 겹침**(A가 유일한 다른 운영진 B를 강등하는 동안 B가 아닌 A가 탈퇴) → 둘 다 성공하면 운영진 0명. 직렬화되어 뒤쪽이 거절돼야 한다 → Task 6 경합 테스트.

---

### Task 1: 스키마·엔티티·설정·에러 코드

**Files:**
- Create: `apps/api/src/main/resources/db/migration/V17__admin_web.sql`
- Create: `apps/api/src/main/java/com/theclimbingnight/auth/websession/{WebSession,WebSessionRepository,AdminWebProperties}.java`
- Create: `apps/api/src/main/java/com/theclimbingnight/user/role/{RoleChangeLog,RoleChangeLogRepository}.java`
- Modify: `common/ErrorCode.java`, `src/main/resources/application.yml`, `application-local.yml`, `src/test/java/com/theclimbingnight/ServiceTransactionConventionTest.java`
- Test: `src/test/java/com/theclimbingnight/auth/websession/WebSessionTest.java`, `.../auth/websession/WebSessionRepositoryTest.java`

**Interfaces:**
- Produces:
  - `WebSession`: `static WebSession create(long userId, String tokenHash, Instant now)`(`lastUsedAt = createdAt = now`), `boolean isValidAt(Instant now)`(설정값의 7일·30일 규칙), `boolean touch(Instant now)`(1분 넘게 지났으면 갱신하고 true), getters. 기간 상수 `IDLE = Duration.ofDays(7)`, `MAX = Duration.ofDays(30)`, `TOUCH_INTERVAL = Duration.ofMinutes(1)`.
  - `WebSessionRepository`: `Optional<WebSession> findByTokenHash(String)`, `void deleteAllByUserId(long)`(벌크 `@Modifying(flushAutomatically = true)`), `int deleteExpired(Instant idleBefore, Instant createdBefore)`(벌크).
  - `RoleChangeLog`: `static RoleChangeLog of(long actorId, long targetId, Role from, Role to)`.
  - `RoleChangeLogRepository`: `Page<RoleChangeLog> findAllByOrderByIdDesc(Pageable)`.
  - `AdminWebProperties`(`@ConfigurationProperties("app.admin-web")` record): `boolean cookieSecure`(기본 true), `List<String> extraAllowedOrigins`(기본 빈 목록).

- [ ] **Step 1: 실패하는 테스트 작성**
  - `WebSessionTest`: `마지막_사용_7일이_지나면_무효다`(6일 23시간 59분은 유효, 7일 정각은 무효), `만든_지_30일이_지나면_계속_써도_무효다`, `1분이_안_지났으면_touch하지_않는다`.
  - `WebSessionRepositoryTest`(`@DataJpaTest`, 기존 저장소 테스트와 같은 Import): `토큰_해시는_유일하다`(같은 해시 두 번 저장 → `DataIntegrityViolationException`), `만료된_세션만_지운다`, `사용자의_세션을_모두_지운다`.
- [ ] **Step 2: 실패 확인.** `./gradlew test --tests 'com.theclimbingnight.auth.websession.*'` → 컴파일 실패.
- [ ] **Step 3: 마이그레이션·엔티티·설정 구현.**
  - `web_sessions(id BIGINT AUTO_INCREMENT PK, user_id BIGINT NOT NULL FK users, token_hash CHAR(64) NOT NULL UNIQUE, created_at DATETIME(6) NOT NULL, last_used_at DATETIME(6) NOT NULL)`, `INDEX(user_id)`, `INDEX(last_used_at)`. 만료 시각 컬럼은 두지 않고 두 시각으로 계산한다.
  - `role_change_logs(id, actor_user_id FK users, target_user_id FK users, from_role VARCHAR(16) NOT NULL, to_role VARCHAR(16) NOT NULL, created_at DATETIME(6) NOT NULL)`, `INDEX(target_user_id)`. 역할 컬럼은 `users.role`과 같은 `VARCHAR(16)`.
  - 엔진·문자셋은 V16과 같게.
  - `application.yml`: `app.admin-web.cookie-secure: true`, `extra-allowed-origins: []`. `application-local.yml`: `cookie-secure: false`, `extra-allowed-origins: [http://localhost:3000]`.
  - 에러 코드 8개 추가. `ServiceTransactionConventionTest.PACKAGES`에 `com.theclimbingnight.auth.websession`, `com.theclimbingnight.user.role`.
- [ ] **Step 4: 통과 확인.** `./gradlew test` → 전체 PASS.
- [ ] **Step 5: 커밋.** `Feat(api) : 관리자 웹 세션·등급 기록 스키마 추가`

### Task 2: 로그인 코드 발급과 시도 제한

**Files:**
- Create: `auth/websession/{WebLoginCodes,WebLoginRateLimiter,WebLoginCodeController,DevWebLoginCodeController}.java`, `auth/websession/dto/WebLoginCodeResponse.java`, `auth/web/BearerOnly.java`
- Test: `.../auth/websession/WebLoginCodesTest.java`, `.../WebLoginRateLimiterTest.java`, `.../WebLoginCodeControllerTest.java`, `.../DevWebLoginCodeControllerProfileTest.java`

**Interfaces:**
- Produces:
  - `@BearerOnly`(METHOD·TYPE, RUNTIME): 쿠키 세션을 받지 않는 핸들러 표시. Task 4가 읽는다.
  - `WebLoginCodes`(`@Component`, synchronized 메서드): `WebLoginCodeResponse issue(long userId)`, `OptionalLong consume(String rawInput)`(정규화 → 있으면 지우고 사용자 ID, 만료·없음이면 빈 값). 발급 때 만료된 항목을 지운다.
  - `WebLoginCodeResponse(String code, OffsetDateTime expiresAt)`: `code`는 하이픈 없는 8자(화면 끊어 쓰기는 앱이 한다).
  - `WebLoginRateLimiter.acquire(String ip)`: 넘으면 `BusinessException(AUTH_WEB_CODE_RATE_LIMITED)`. `DmRateLimiter`와 같은 슬라이딩 윈도우·청소 방식.
  - `POST /api/v1/web-login-codes` → 201 `WebLoginCodeResponse`, `@RequireRole(Role.ADMIN) @BearerOnly`.
  - `POST /api/v1/dev/web-login-codes?userId=` → 201, `@Profile("local") @PublicApi`. 대상이 활성 ADMIN이 아니면 404.

- [ ] **Step 1: 실패하는 테스트 작성**
  - `WebLoginCodesTest`(고정 `Clock`·시드 고정 `SecureRandom` 대신 결정적 바이트를 주는 하위 클래스): `코드는_정해진_글자_8자다`, `하이픈과_공백과_소문자를_무시하고_찾는다`(`"k7q2-mx4p "` → 사용자 ID), `한_번_쓰면_다시_쓸_수_없다`, `60초가_지나면_못_쓴다`(59초 성공, 60초 정각 실패), `새로_받으면_이전_코드는_못_쓴다`.
  - `WebLoginRateLimiterTest`: `같은_IP는_60초에_10번까지다`(11번째 429), `60초가_지나면_다시_받는다`, `IP가_다르면_따로_센다`.
  - `WebLoginCodeControllerTest`(`@WebMvcTest`, `MembershipRequestControllerTest`와 같은 Import): `운영진은_코드를_받는다`(201, `code` 8자), `동호회원은_403이다`, `비로그인은_401이다`.
  - `DevWebLoginCodeControllerProfileTest`(`@SpringBootTest`, 기본 프로필): `local이_아니면_개발용_코드_API가_없다`(컨텍스트에 `DevWebLoginCodeController` 빈이 없음).
- [ ] **Step 2: 실패 확인.** `./gradlew test --tests '*WebLogin*' --tests '*DevWebLogin*'` → FAIL.
- [ ] **Step 3: 구현.** 코드 글자는 `SecureRandom.nextInt(31)`로 고른다.
- [ ] **Step 4: 통과 확인.** `./gradlew test` → PASS.
- [ ] **Step 5: 커밋.** `Feat(api) : 관리자 웹 로그인 코드 발급 추가`

### Task 3: 세션 만들기·확인·로그아웃·청소

**Files:**
- Create: `auth/websession/{WebSessionService,WebSessionCookies,WebSessionController,WebSessionCleanupJob,AdminWebCsrfGuard}.java`, `auth/websession/dto/WebSessionCreateRequest.java`, `auth/web/AdminWebApi.java`
- Test: `.../auth/websession/WebSessionServiceTest.java`, `.../AdminWebCsrfGuardTest.java`, `.../WebSessionControllerTest.java`

**Interfaces:**
- Consumes: Task 1 `WebSession`·저장소·`AdminWebProperties`, Task 2 `WebLoginCodes.consume`, `WebLoginRateLimiter.acquire`. `UserRepository.findById`, `UserService`의 `UserResponse` 만들기(`GET /users/me`와 같은 방법).
- Produces:
  - `@AdminWebApi`(METHOD·TYPE): `@RequireRole(ADMIN)`가 아니어도 쿠키 세션을 받는 핸들러 표시.
  - `WebSessionService`:
    - `Created exchange(String code, String ip)` → `record Created(String rawToken, UserResponse user)`. 순서: 시도 제한 → 코드 소비(없으면 `AUTH_WEB_CODE_INVALID`) → 사용자가 활성 ADMIN인지(아니면 `AUTH_WEB_CODE_INVALID`) → 저장.
    - `@Transactional Optional<AuthenticatedUser> authenticate(String rawToken)`: 해시로 찾고, 만료면 행을 지우고 빈 값, 사용자가 활성 ADMIN이 아니면 빈 값, 유효하면 `touch` 후 `AuthenticatedUser(id, ADMIN)`.
    - `void logout(String rawToken)`, `void logoutAll(long userId)`(= `deleteAllByUserId`).
    - `static String hash(String rawToken)`(SHA-256 hex 소문자).
  - `WebSessionCookies`: `ResponseCookie issue(String rawToken)`, `ResponseCookie clear()`, `Optional<String> read(HttpServletRequest)`, 상수 `NAME = "tcn_admin"`. 속성은 Global Constraints 그대로.
  - `AdminWebCsrfGuard.check(HttpServletRequest)`: 실패하면 `BusinessException(AUTH_CSRF_REJECTED)`. `boolean needsCheck(String method)`(GET·HEAD·OPTIONS 외 true).
  - `WebSessionController`:
    - `POST /api/v1/web-sessions` `{ code }`(`@NotBlank`, 최대 32자) → 201, `Set-Cookie`, `ApiResponse<UserResponse>`. `@PublicApi`. 컨트롤러 첫 줄에서 `AdminWebCsrfGuard.check`.
    - `DELETE /api/v1/web-sessions/current` → 204, 쿠키 지움. `@AdminWebApi @RequireRole(ADMIN)`. 쿠키가 없으면(= Bearer로 부름) 세션 삭제 없이 204.
    - `DELETE /api/v1/web-sessions` → 204, 쿠키 지움, 호출자 세션 전부 삭제. `@AdminWebApi @RequireRole(ADMIN)`.
  - `WebSessionCleanupJob`: `@Scheduled(cron = "0 30 4 * * *", zone = "Asia/Seoul")`, `deleteExpired(now - 7일, now - 30일)`. `SchedulingConfig` 조건 아래에 둔다(기존 `PushTokenCleanupJob`과 같은 방식).

- [ ] **Step 1: 실패하는 테스트 작성**
  - `WebSessionServiceTest`(Mockito): `맞는_코드면_세션을_저장하고_원문_토큰을_돌려준다`(저장된 해시 = `hash(rawToken)`, 원문은 저장 안 됨), `틀린_코드는_AUTH_WEB_CODE_INVALID다`, `코드_주인이_그새_강등됐으면_AUTH_WEB_CODE_INVALID다`, `시도_제한이_코드_확인보다_먼저다`(제한에 걸리면 `consume`을 부르지 않음), `만료된_세션은_지우고_빈_값이다`, `ADMIN이_아닌_사용자의_세션은_빈_값이다`, `유효한_세션은_1분마다만_touch한다`.
  - `AdminWebCsrfGuardTest`: `헤더와_Origin이_맞으면_통과한다`(`Host: wildbychoice.dpdns.org`, `Origin: https://wildbychoice.dpdns.org`), `X_Admin_Web이_없으면_403이다`, `Origin이_없으면_403이다`, `Origin이_다른_호스트면_403이다`, `http_Origin은_Host가_같아도_403이다`, `추가_허용_출처면_Host와_달라도_통과한다`(`Host: localhost:8080`, `Origin: http://localhost:3000`, 설정에 그 출처), `GET은_검사하지_않는다`.
  - `WebSessionControllerTest`(`@WebMvcTest`): `코드_교환은_201과_쿠키를_준다`(`Set-Cookie`에 `tcn_admin=`, `Path=/api`, `HttpOnly`, `SameSite=Strict`, `Secure`, `Max-Age=2592000`), `코드_교환도_CSRF_조건을_본다`(헤더 없으면 403), `로그아웃은_쿠키를_지운다`(`Max-Age=0`).
- [ ] **Step 2: 실패 확인.** `./gradlew test --tests 'com.theclimbingnight.auth.websession.*'` → FAIL.
- [ ] **Step 3: 구현.** 해시는 `MessageDigest.getInstance("SHA-256")`, 비교는 DB 유니크 조회로 한다(원문 비교 없음).
- [ ] **Step 4: 통과 확인.** `./gradlew test` → PASS.
- [ ] **Step 5: 커밋.** `Feat(api) : 관리자 웹 세션 만들기·로그아웃 추가`

### Task 4: `AuthInterceptor` 쿠키 인증·범위·CSRF

**Files:**
- Modify: `auth/web/AuthInterceptor.java`, `auth/web/PublicApi.java`(Javadoc), `user/controller/UserController.java`(`getMe`에 `@AdminWebApi`)
- Test: `src/test/java/com/theclimbingnight/auth/web/AuthInterceptorCookieTest.java`(`@WebMvcTest` + 시험용 컨트롤러), `src/test/java/com/theclimbingnight/AdminWebSessionIntegrationTest.java`(`@SpringBootTest`)

**Interfaces:**
- Consumes: Task 2 `@BearerOnly`, Task 3 `@AdminWebApi`, `WebSessionService.authenticate`, `WebSessionCookies.read`, `AdminWebCsrfGuard`.
- Produces: 인증 순서(설계 5-4 그대로).
  1. `Authorization` 헤더가 있으면 지금 코드 그대로(쿠키·CSRF 안 봄).
  2. 헤더가 없고 쿠키가 있고 **핸들러가 쿠키를 받는 곳**(`@RequireRole`의 값이 `ADMIN`이거나 `@AdminWebApi`가 있고, `@BearerOnly`가 없음)이면 `authenticate`. 성공하면 `AdminWebCsrfGuard.needsCheck`일 때 `check` 뒤 사용자 설정. 실패(빈 값)면 3으로.
  3. 쿠키가 없거나, 쿠키를 받지 않는 핸들러거나, 2에서 실패: `@PublicApi`(역할 없음)면 비로그인 통과, 아니면 401 `AUTH_REQUIRED`.

- [ ] **Step 1: 실패하는 테스트 작성**
  - `AuthInterceptorCookieTest`(시험용 컨트롤러에 ADMIN·USER·`@PublicApi`·`@BearerOnly`·`@AdminWebApi` 핸들러):
    - `유효한_쿠키로_운영진_API를_부른다`(GET 200).
    - `쿠키로_쓰기_요청은_CSRF를_통과해야_한다`(POST 헤더 없음 403 `AUTH_CSRF_REJECTED`, 헤더·Origin 맞으면 200).
    - `쿠키만으로는_USER_API를_부를_수_없다`(401).
    - `쿠키만으로는_웹_로그인_코드를_받을_수_없다`(`@BearerOnly` 401).
    - `만료된_쿠키로_공개_API를_부르면_비로그인으로_통과한다`(200, `@CurrentUser` null).
    - `Bearer가_있으면_쿠키는_보지_않는다`(Bearer USER + 유효한 ADMIN 쿠키로 ADMIN API → 403, CSRF 헤더 없이도 Bearer 쓰기는 통과).
    - `AdminWebApi는_역할이_USER여도_쿠키를_받는다`(`GET /users/me` 대응).
  - `AdminWebSessionIntegrationTest`(실제 컨텍스트·H2): `코드로_로그인해_회원_목록을_보고_로그아웃한다`(Bearer ADMIN으로 코드 발급 → 교환 → 쿠키로 `GET /api/v1/members` 200 → `DELETE /web-sessions/current` → 같은 쿠키로 401), `강등되면_웹_세션이_바로_막힌다`(쿠키 로그인 뒤 DB에서 역할을 MEMBER로 바꾸면 다음 요청 401).
- [ ] **Step 2: 실패 확인.** `./gradlew test --tests '*AuthInterceptorCookie*' --tests '*AdminWebSessionIntegration*'` → FAIL.
- [ ] **Step 3: 구현.** 기존 Bearer 분기는 손대지 않고, 헤더가 없을 때의 분기만 위 순서로 바꾼다. `PublicApi` Javadoc에 "무효 쿠키는 무시한다" 한 줄.
- [ ] **Step 4: 통과 확인.** `./gradlew test` → 전체 PASS(기존 인증 테스트 포함).
- [ ] **Step 5: 커밋.** `Feat(api) : 쿠키 세션으로 관리자 API 인증`

### Task 5: 등급 변경과 기록

**Files:**
- Create: `user/role/{RoleChangeService,RoleChangeController}.java`, `user/role/dto/{RoleChangeRequest,RoleChangeResponse,RoleChangeLogResponse}.java`
- Modify: `user/repository/UserRepository.java`
- Test: `.../user/role/RoleChangeServiceTest.java`, `.../user/role/RoleChangeControllerTest.java`, `.../user/role/RoleChangeRaceTest.java`(실제 DB)

**Interfaces:**
- Consumes: Task 1 `RoleChangeLog`·저장소, Task 3 `WebSessionService.logoutAll`, `RosterMemberRepository.findByUserId`.
- Produces:
  - `UserRepository.findActiveAdminsAndUserForUpdate(long userId) -> List<User>`: `select u from User u where (u.role = ADMIN and u.status = ACTIVE) or u.id = :userId order by u.id asc`, `@Lock(PESSIMISTIC_WRITE)`. Javadoc: "운영진 수를 판정하는 쓰기(등급 변경·탈퇴)는 반드시 이것으로 잠근다."
  - `RoleChangeService.change(long actorId, long targetId, Role to) -> RoleChangeResponse`(`@Transactional`). `findActiveAdminsAndUserForUpdate(targetId)`와 호출자 확인을 한 번에 하기 위해 잠금 집합은 "활성 ADMIN ∪ 대상"이다(호출자는 ADMIN이면 이미 들어 있다). 판정 순서:
    1. `to`가 ADMIN·MEMBER가 아니면 `COMMON_VALIDATION_FAILED`.
    2. 잠근 목록에 호출자가 활성 ADMIN으로 없으면 `AUTH_FORBIDDEN`.
    3. `actorId == targetId` → `USER_ROLE_SELF`.
    4. 대상이 없거나 탈퇴 → `COMMON_NOT_FOUND`.
    5. 대상 역할 == `to` → `USER_ROLE_UNCHANGED`.
    6. `to == ADMIN`: 대상이 MEMBER가 아니거나 명부 연결 없음 → `USER_ROLE_NOT_MEMBER`.
    7. `to == MEMBER`(대상은 ADMIN): 강등 뒤 활성 ADMIN이 0명 → `USER_ROLE_LAST_ADMIN`. 통과하면 `logoutAll(targetId)`.
    8. `changeRole`, `RoleChangeLog` 저장.
  - `RoleChangeResponse(long userId, Role role)`.
  - `PUT /api/v1/users/{userId}/role` `{ role }`(`@NotNull`) → 200. `@RequireRole(ADMIN)`.
  - `GET /api/v1/role-changes?page&size` → `PageResponse<RoleChangeLogResponse>`, 최신순. `RoleChangeLogResponse(long id, long actorId, String actorNickname, long targetId, String targetNickname, Role fromRole, Role toRole, OffsetDateTime createdAt)`, 탈퇴자 닉네임은 null. `@RequireRole(ADMIN)`.

- [ ] **Step 1: 실패하는 테스트 작성**
  - `RoleChangeServiceTest`(Mockito): 위 판정 1~7 각각 하나씩(`명부에_없는_동호회원은_운영진이_될_수_없다`, `USER는_운영진이_될_수_없다`, `자기_자신은_바꿀_수_없다`, `이미_그_등급이면_409다`, `그새_강등된_호출자는_403이다`), `승급하면_기록을_남긴다`(from MEMBER to ADMIN, actor·target), `강등하면_대상의_웹_세션을_모두_지운다`, `잠금은_한_번의_정렬된_조회로_건다`(`findByIdForUpdate`를 부르지 않음).
  - `RoleChangeControllerTest`(`@WebMvcTest`): `USER_역할로_바꾸려_하면_400이다`, `동호회원은_403이다`, `기록은_최신순이다`.
  - `RoleChangeRaceTest`(`@SpringBootTest(properties = "spring.datasource.url=jdbc:h2:mem:role-race;MODE=MySQL;LOCK_TIMEOUT=10000")`, `@Transactional(propagation = NOT_SUPPORTED)`, `SessionLockIntegrationTest`·`DmImageCleanupRaceTest`의 latch·`assertBlocked` 방식): `서로를_동시에_강등하면_한쪽만_성공한다`(운영진 A·B, A 트랜잭션이 잠금을 쥔 채 멈춘 동안 B의 강등이 막히는지 `assertBlocked`, 풀린 뒤 B는 `AUTH_FORBIDDEN`, 최종 ADMIN 1명).
- [ ] **Step 2: 실패 확인.** `./gradlew test --tests 'com.theclimbingnight.user.role.*'` → FAIL.
- [ ] **Step 3: 구현.**
- [ ] **Step 4: 통과 확인.** `./gradlew test` → PASS.
- [ ] **Step 5: 커밋.** `Feat(api) : 운영진 등급 변경과 기록 추가`

### Task 6: 탈퇴 연동(마지막 운영진 거절·세션 삭제)

**Files:**
- Create: `auth/websession/WebSessionWithdrawalListener.java`
- Modify: `user/service/UserService.java`(`withdraw`), `user/service/AccountWithdrawalService.java`
- Test: `.../user/service/UserServiceTest.java`(기존에 추가), `.../user/service/AccountWithdrawalServiceTest.java`(기존에 추가), `src/test/java/com/theclimbingnight/WithdrawalDataIntegrationTest.java`(기존에 추가), `.../user/role/RoleChangeRaceTest.java`(추가)

**Interfaces:**
- Consumes: Task 5 `findActiveAdminsAndUserForUpdate`, Task 1 `WebSessionRepository.deleteAllByUserId`.
- Produces:
  - `UserService.withdraw(long userId)`: 첫 잠금을 `findByIdForUpdate(userId)`에서 `findActiveAdminsAndUserForUpdate(userId)`로 바꾸고 그 목록에서 사용자를 고른다. 사용자가 활성이 아니면 지금처럼 `AUTH_REQUIRED`. 사용자가 ADMIN이고 목록의 활성 ADMIN이 그 사람뿐이면 `USER_WITHDRAW_LAST_ADMIN`. 그 뒤는 지금 그대로. 메서드 위 주석의 잠금 순서 설명을 고친다.
  - `UserService.ensureNotLastAdmin(long userId)`(읽기 전용): 같은 조건을 잠금 없이 확인해 같은 에러.
  - `AccountWithdrawalService.withdraw`: 맨 앞(Apple `exchange` 전)에 `userService.ensureNotLastAdmin(userId)`.
  - `WebSessionWithdrawalListener`: `@EventListener UserWithdrawnEvent` → `deleteAllByUserId`(기존 `InquiryWithdrawalListener`와 같은 방식).

- [ ] **Step 1: 실패하는 테스트 작성**
  - `UserServiceTest`: `마지막_운영진은_탈퇴할_수_없다`, `운영진이_둘이면_탈퇴할_수_있다`, `동호회원_탈퇴는_운영진_수와_무관하다`.
  - `AccountWithdrawalServiceTest`: `마지막_운영진이면_Apple_토큰을_건드리지_않는다`(`appleTokenRevoker.exchange`·`revoke` 호출 없음).
  - `WithdrawalDataIntegrationTest`: `탈퇴하면_웹_세션이_지워진다`.
  - `RoleChangeRaceTest`: `강등과_탈퇴가_겹치면_운영진이_남는다`(운영진 A·B·C 중 A가 B를 강등하는 트랜잭션이 잠금을 쥔 채 멈춘 동안 C의 탈퇴가 막히는지 `assertBlocked`; 풀린 뒤 C 탈퇴 성공, 최종 ADMIN은 A 1명. 이어서 A 탈퇴는 `USER_WITHDRAW_LAST_ADMIN`).
- [ ] **Step 2: 실패 확인.** `./gradlew test --tests '*UserServiceTest' --tests '*AccountWithdrawal*' --tests '*WithdrawalDataIntegration*' --tests '*RoleChangeRace*'` → FAIL.
- [ ] **Step 3: 구현.**
- [ ] **Step 4: 통과 확인.** `./gradlew test` → 전체 PASS(기존 탈퇴 테스트 포함).
- [ ] **Step 5: 커밋.** `Feat(api) : 마지막 운영진 탈퇴 막기와 웹 세션 정리`

### Task 7: 회원 표 통계·정렬·필터

**Files:**
- Create: `membership/dto/{MemberAttendance,MemberPenalties,MemberSort,MemberPeriod}.java`, `membership/repository/MemberStatsQueryRepository.java`
- Modify: `membership/dto/MemberResponse.java`, `membership/service/MemberService.java`, `membership/controller/MemberController.java`, `membership/repository/MemberQueryRepository.java`(필요 없어지면 삭제)
- Test: `.../membership/service/MemberServiceTest.java`(추가), `.../membership/repository/MemberStatsQueryRepositoryTest.java`, `.../membership/controller/MemberControllerTest.java`(추가)

**Interfaces:**
- Produces:
  - `MemberResponse(long userId, String nickname, Role role, Long rosterMemberId, String somoimNickname, OffsetDateTime joinedAt, MemberAttendance attendance, MemberPenalties penalties)`. 앞 다섯 필드는 지금 그대로(앱 호환). `joinedAt` = `users.created_at`(KST 오프셋).
  - `MemberAttendance(long attended, long total, BigDecimal rate)`, `MemberPenalties(long total, long recent)`. 명부 연결이 없으면 `attended` 0, `penalties` 0/0.
  - `MemberPeriod`: `MONTH`·`QUARTER`·`YEAR`·`ALL`. 앞 셋은 `AttendancePeriod.rangeOf(오늘 KST)`, `ALL`은 2000-01-01~2100-12-31.
  - `MemberSort`: 쿼리 값 `nickname`·`joinedAt`·`attendanceRate`·`penaltyTotal`·`penaltyRecent` + `,asc|,desc`(없으면 asc). 기본 `nickname,asc`. 같으면 `u.id asc`. 모르는 값은 400.
  - `GET /api/v1/members?q&role&period&sort&page&size`: `role`은 MEMBER·ADMIN(없으면 둘 다, 그 밖은 400), `period` 기본 `QUARTER`.
  - `MemberStatsQueryRepository.search(String q, Role role, Instant from, Instant to, Instant recentFrom, MemberSort sort, Pageable) -> Page<MemberRow>`: 참석 수(기존 `countAttended`와 같은 조건)와 블랙리스트 수(취소 안 된 것, 최근은 `meetup.startsAt >= recentFrom`, `PenaltyService`의 3개월 계산)를 한 쿼리에서 집계하고 정렬·페이지를 SQL에서 한다. `total`(분모)은 서비스가 `MeetupRepository.countHeld(from, to)`로 한 번 구해 모든 줄에 넣는다.

- [ ] **Step 1: 실패하는 테스트 작성**
  - `MemberStatsQueryRepositoryTest`(`@DataJpaTest`, 회원 4명·벙 5개·참석·블랙리스트를 넣음): `기간_안의_참석만_센다`(분기 첫날 00:00 KST 시작 벙은 포함, 전 분기 마지막 날 23:59 KST 시작 벙은 제외), `취소된_벙과_기록_전_벙은_세지_않는다`, `취소된_블랙리스트는_세지_않는다`, `참석_많은_순으로_정렬한다`(동률은 id 오름차순), `최근_블랙리스트_순으로_정렬한다`, `역할로_거른다`, `명부_없는_운영진도_0으로_나온다`.
  - `MemberServiceTest`: `참석률은_공통_분모로_소수_첫째_자리까지다`(13/16 → 81.3), `열린_벙이_없으면_참석률은_null이다`.
  - `MemberControllerTest`: `모르는_정렬_값은_400이다`, `USER_역할_필터는_400이다`, `기본_기간은_분기다`.
- [ ] **Step 2: 실패 확인.** `./gradlew test --tests 'com.theclimbingnight.membership.*'` → FAIL.
- [ ] **Step 3: 구현.** 정렬 열은 enum → 고정 SQL 조각으로만 바꾼다(입력 문자열을 SQL에 넣지 않는다).
- [ ] **Step 4: 통과 확인.** `./gradlew test` → PASS. 앱 `apps/mobile/types/api/`의 `MemberResponse`는 06에서 넓힌다(새 필드는 무시돼도 동작).
- [ ] **Step 5: 커밋.** `Feat(api) : 회원 목록에 참석률·블랙리스트 통계 추가`

### Task 8: 참석 일괄 보정

**Files:**
- Create: `attendance/dto/{AttendanceBulkCorrectRequest}.java`
- Modify: `attendance/service/AttendanceService.java`, `attendance/repository/AttendanceRepository.java`, `meetup/controller/MeetupController.java` 또는 새 `attendance/controller/MeetupAttendanceController.java`
- Test: `.../attendance/service/AttendanceServiceTest.java`(추가), `.../attendance/controller/MeetupAttendanceControllerTest.java`

**Interfaces:**
- Produces:
  - `AttendanceBulkCorrectRequest(@NotNull @Size(min = 1, max = 100) List<@NotNull Long> attendanceIds, @NotNull AttendanceResult result)`.
  - `AttendanceService.correctAll(long meetupId, long adminId, List<Long> attendanceIds, AttendanceResult result) -> List<AttendanceResponse>`(`@Transactional`). 잠금 순서는 `correct`와 같다: 운영진 행 → 벙 행 → 참석 행들(id 오름차순 `FOR UPDATE`, 새 저장소 메서드 `findAllByIdForUpdate`) → 블랙리스트. 하나라도 그 벙의 기록이 아니거나 없으면 `COMMON_NOT_FOUND`(아무것도 바꾸지 않음). 각 행의 결과 바꾸기와 블랙리스트 생성·취소는 `correct`와 같은 private 메서드를 함께 쓴다.
  - `PUT /api/v1/meetups/{id}/attendances` → 200 `List<AttendanceResponse>`, `@RequireRole(ADMIN)`.

- [ ] **Step 1: 실패하는 테스트 작성**
  - `AttendanceServiceTest`: `여러_명을_한_번에_노쇼로_바꾸면_블랙리스트가_각각_생긴다`, `노쇼를_참석으로_되돌리면_블랙리스트가_취소된다`, `다른_벙의_기록이_섞이면_아무것도_바꾸지_않는다`, `같은_결과면_블랙리스트를_새로_만들지_않는다`, `중복_id는_한_번만_처리한다`.
  - `MeetupAttendanceControllerTest`: `101개면_400이다`, `빈_목록은_400이다`, `동호회원은_403이다`.
- [ ] **Step 2: 실패 확인.** `./gradlew test --tests 'com.theclimbingnight.attendance.*'` → FAIL.
- [ ] **Step 3: 구현.** `correct`도 같은 private 메서드를 쓰게 고친다(동작 변화 없음, 기존 테스트로 확인).
- [ ] **Step 4: 통과 확인.** `./gradlew test` → PASS.
- [ ] **Step 5: 커밋.** `Feat(api) : 벙 참석 일괄 보정 추가`

### Task 9: 명부 메모 수정

**Files:**
- Create: `roster/dto/RosterMemberUpdateRequest.java`, `roster/service/RosterCommandService.java`(또는 기존 서비스에 메서드)
- Modify: `roster/entity/RosterMember.java`(`changeNote(String)`), `roster/controller/RosterMemberController.java`
- Test: `.../roster/service/RosterCommandServiceTest.java`, `.../roster/controller/RosterMemberControllerTest.java`(추가)

**Interfaces:**
- Produces: `PATCH /api/v1/roster-members/{id}` `{ note }` → 200 `RosterMemberResponse`, `@RequireRole(ADMIN)`. `RosterMemberUpdateRequest(@Size(max = <note 컬럼 길이>) String note)`. 서비스는 `strip()` 뒤 빈 값이면 null.

- [ ] **Step 1: 실패하는 테스트 작성.** `메모를_고친다`, `빈_메모는_null로_저장한다`, `없는_명부는_404다`, `한도를_넘으면_400이다`, `동호회원은_403이다`.
- [ ] **Step 2: 실패 확인.** `./gradlew test --tests 'com.theclimbingnight.roster.*'` → FAIL.
- [ ] **Step 3: 구현.**
- [ ] **Step 4: 통과 확인.** `./gradlew test` → PASS.
- [ ] **Step 5: 커밋.** `Feat(api) : 명부 메모 수정 추가`

### Task 10: 문서 반영

**Files:**
- Modify: `.claude/skills/api-conventions/SKILL.md`(에러 코드 8개 표에 추가), `.claude/rules/api.md`, `docs/architecture.md`, `apps/web/content/privacy.ts`, `docs/content-todo.md`, `deploy/README.md`

- [ ] **Step 1: `.claude/rules/api.md`에 세 줄 추가.**
  - 쿠키 세션(`tcn_admin`)은 ADMIN API·`@AdminWebApi`에서만 통하고 `@BearerOnly`에서는 안 통한다. `@PublicApi`에서 무효 쿠키는 무시한다(헤더 무효는 401인 것과 다름).
  - 쿠키로 인증된 쓰기는 `AdminWebCsrfGuard`(`X-Admin-Web: 1` + Origin)를 거친다.
  - 운영진 수를 판정하는 쓰기(등급 변경·탈퇴)는 `UserRepository.findActiveAdminsAndUserForUpdate`로 잠근다.
- [ ] **Step 2: `docs/architecture.md`.** 6장 ADMIN 지정("관리자 웹에서"), 명부 CSV(관리자 웹 업로드, 스크립트는 비상용), 9장 화면 표의 관리자 웹 행(경로 요약 `/admin/*`과 앱 `admin/web-login` 행 추가), 10장에 `web_sessions`·`role_change_logs`.
- [ ] **Step 3: 개인정보처리방침.** `privacy.ts`에 "운영진 웹 로그인 세션(로그아웃·만료·탈퇴 시 삭제)"과 "운영진 등급 변경 기록(회원 번호, 바뀐 등급, 시각)"을 지금 문서 형식대로 넣는다. 정하지 못한 문안은 `[확인 필요: …]`로 두고 `docs/content-todo.md`에 적는다. 웹 테스트(`pnpm test`)·lint가 통과하는지 `apps/web`에서 확인한다.
- [ ] **Step 4: `deploy/README.md`.** 관리자 웹 주소(`https://<도메인>/admin`), 첫 ADMIN은 DB에서 지정하고 그 뒤로는 웹에서 지정, 운영 앱 로그인 키가 있어야 코드를 받을 수 있다는 점, 배포 뒤 확인 목록(쿠키 속성, 다른 출처 POST 403, V17 validate, web 메모리).
- [ ] **Step 5: 확인과 커밋.** `./gradlew test` PASS, `apps/web`에서 `pnpm lint && pnpm test` PASS. `Docs : 관리자 웹 API 규칙과 문서 반영`
