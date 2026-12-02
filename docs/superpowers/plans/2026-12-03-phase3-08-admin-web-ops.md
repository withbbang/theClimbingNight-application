# 관리자 웹 운영 화면 (계획 08) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 관리자 웹에 벙(목록·개설·수정·복제·취소·신청자·참석 보정·일괄 표시), 공지, 문의, 신고, 앱 설정 화면을 만들고, 07·07b에서 넘긴 이월 항목과 배포 문서를 끝낸다.

**Architecture:** 화면이 부르는 API는 거의 다 있다(아래 "API 사실"). API 변경은 넷뿐이다: 잠금 충돌 409 공통 처리(설계 결정 필요), `GET /meetups/{id}`에 `@AdminWebApi`, 웹 전용 빈 3개에 `@ConditionalOnWebApplication(SERVLET)`, 웹 로그인 코드 응답에 `expiresInSeconds`. 웹 화면은 07과 같은 틀(`app/admin/(console)/` 클라이언트 컴포넌트, TanStack Query + `adminFetch`, 쓰기는 `useAdminMutation`, 표는 `DataTable`, 고르기는 `BulkBar`, 위험 동작은 `ConfirmDialog`). 도메인 판정(벙 단계에 따라 되는 동작 등)은 API가 최종이고, 웹은 버튼을 보이고 숨기는 보조 판단만 앱과 같은 규칙으로 한다.

**Tech Stack:** Spring Boot / JPA / JUnit 5 · Next.js 16.4 App Router / React 19.3 / TanStack Query 5 / Tailwind 4 / `motion/react` / Vitest + Testing Library / `@phosphor-icons/react` · Expo / jest-expo.

**Spec:** `docs/superpowers/specs/2026-12-02-phase3-admin-web-design.md` (2장, 7-2·7-4·7-5, 9장, 11·12·13장, 14장의 08)

**이어받는 것:** 계획 07(`docs/superpowers/plans/2026-12-02-phase3-07-admin-web-members.md`)·07b(`2026-12-03-phase3-07b-admin-web-followups.md`)의 부품·규칙(`.claude/rules/web.md` 관리자 줄 전부)과 메모리 `plan4-carry-forward.md`의 "계획 07 + 07b" 이월.

## API 사실 (조사 결과, 모두 `/api/v1`)

- 벙: `GET /meetups?from&to`(날짜, 최대 62일, 취소 포함, 시작순, `@AdminWebApi`) · `GET /meetups/{id}` → `MeetupDetailResponse`(지금 쿠키 불가 → Task 2) · `POST /meetups` 201 · `PUT /meetups/{id}`(전체 교체) · `POST /meetups/{id}/cancel` · `POST /meetups/{id}/copy {startsAt, endsAt}` 201(가져온 벙은 404). 요청: `title` 1~100, `placeName` 1~100, `description` ≤5000|null, `startsAt`·`endsAt`(종료는 시작 뒤 24시간 안), `capacity` 1~500, `lateCancelHours` 0~168, `participantsVisible`. 에러: `MEETUP_START_IN_PAST`·`MEETUP_ALREADY_STARTED`·`MEETUP_ENDED`·`MEETUP_CANCELED`.
- 신청자: `GET /meetups/{id}/applications` → `MeetupApplicationAdminResponse[]`(확정→대기→취소·내보냄 순, 참석 기록 `attendanceId`·`attendanceResult` 포함). 내보내기 = `POST /meetup-applications/{id}/remove` 204(파일 내보내기가 아님). 늦은 취소 기록 `POST /meetup-applications/{id}/penalties` 201.
- 참석: 벙이 끝나고 1분 안에 확정자 전원 `ATTENDED`로 자동 생성. 단건 `PUT /attendances/{id} {result}`, 일괄 `PUT /meetups/{id}/attendances {attendanceIds(1~100), result}`(전부 아니면 전무, 남의 id면 404).
- 공지: `GET /notices`·`/notices/{id}`(`@PublicApi`, 쿠키로 불러도 같은 데이터) · `POST /notices` 201 · `PUT /notices/{id}` · `DELETE /notices/{id}` 204. `{title ≤100, body ≤10000, pinned}`. 작성 때만 푸시.
- 문의: `GET /inquiries?status=OPEN|ANSWERED&page&size` · `GET /inquiries/{id}` · `PUT /inquiries/{id}/answer {answer ≤2000}`(다시 고칠 수 있음, 푸시는 첫 답변만).
- 신고: `GET /report-targets?page&size` · `POST /report-targets/{type}/{id}/actions {action}` 204. USER는 `REMOVE_PROFILE_IMAGE|CLEAR_BIO|REMOVE_PROFILE|DISMISS`, 나머지는 `HIDE|RESTORE|DISMISS`.
- 앱 설정: `GET /app-settings`(`@PublicApi`) · `PUT /app-settings {somoimJoinUrl, smartstoreUrl}`(각 `https://\S+` ≤500, null이면 지움, 전체 교체).
- 앱의 같은 화면(문구·규칙 출처): `apps/mobile/components/meetup/{AdminBar,MeetupForm,ScheduleFields,ApplicationRow,AttendanceSwitch}.tsx`, `apps/mobile/lib/{meetup-form,meetup-status}.ts`, `apps/mobile/app/admin/meetups/[id]/{copy,edit,applications}.tsx`, `apps/mobile/components/notice/NoticeForm.tsx`, `apps/mobile/app/admin/inquiries/*`, `apps/mobile/components/admin/ReportTargetRow.tsx`.

## 설계 결정 (검토 때 정해 주세요)

**잠금 충돌을 409로 (Task 1).** 지금은 교착·잠금 대기 초과가 `Exception` 처리기로 가서 500 `COMMON_INTERNAL_ERROR` + error 로그가 된다. 탈퇴 재판정 경로(`UserService.lockNonAdminForWithdrawal`, 그새 승급된 경우 본인 행을 쥔 채 운영진 행을 잠금)가 등급 변경·운영진 탈퇴와 교착할 수 있다.

| | A. 공통 처리기 (**제안**) | B. 그 경로만 재시도 | C. 그 경로의 잠금 순서를 고침 |
|---|---|---|---|
| 방법 | `GlobalExceptionHandler`가 `PessimisticLockingFailureException`(하위: `CannotAcquireLockException`, `DeadlockLoserDataAccessException`)을 409 `COMMON_CONFLICT_RETRY` "다른 처리와 겹쳤어요. 잠시 뒤 다시 시도해 주세요."로, warn 로그 | 탈퇴 서비스가 잠금 충돌이면 새 트랜잭션으로 한 번 더 | 승급을 발견하면 본인 잠금을 풀고(트랜잭션 롤백 후 처음부터) 운영진 전체 잠금으로 |
| 장점 | 모든 경로(벙 수정·참석 보정·등급 변경 경합)가 같은 응답. 앱·웹은 이미 `message`를 보여 주고, 웹 쓰기는 실패해도 다시 받는다 | 사용자에게 실패가 안 보임 | 교착 원인 제거 |
| 단점 | 사용자가 한 번 더 눌러야 함(아주 드묾) | 재시도용 트랜잭션 분리 코드, 이 경로만 해결 | 트랜잭션 경계를 바꿔야 해 큼, 다른 경로의 교착은 그대로 500 |

A를 제안한다. 교착은 DB가 감지해 한쪽만 롤백하므로 데이터는 맞고, 남는 문제는 "500과 error 로그"뿐이기 때문이다. 자동 재시도는 하지 않는다(쓰기가 두 번 일어날 수 있는 경로가 섞여 있음).

## Global Constraints

- CLAUDE.md, `.claude/rules/api.md`·`web.md`·`mobile.md`·`testing.md`를 따른다. pnpm만(npm·npx·yarn 금지), `.env*` 금지, 새 의존성 없음.
- 커밋 전: 웹 `cd apps/web && pnpm lint && pnpm typecheck && pnpm test`, API `cd apps/api && ./gradlew test`, 모바일을 건드리면 `cd apps/mobile && pnpm lint && pnpm typecheck && pnpm test`.
- 커밋: `.gitmessage.txt` 형식 `Type(scope) : 제목`(50자 이내), 본문 뒤 빈 줄 + `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`(서브에이전트도 이 이름 그대로).
- API 응답·에러 코드는 `api-conventions` 스킬을 따른다. 새 에러 코드는 스킬 표에도 넣는다.
- 웹: 관리자 API는 `adminFetch`로만. 응답 타입은 `types/api/`에 앱 `apps/mobile/types/api/`와 같은 이름으로 복사(필요한 타입이 참조하는 타입까지). 색은 `globals.css` 변수만, 움직임은 `transform`·`opacity`만. 날짜·시각 표시와 변환은 `lib/kst.ts`만(기기 시간대·`Intl` 금지).
- 표: 페이지 크기 50(신고 목록만 20, 카드가 크므로), 서버 정렬이 없는 표는 정렬 머리글을 두지 않는다. 검색은 `useDebouncedValue`(기본값 300ms, Task 3).
- 되돌리기 어려운 동작(벙 취소, 내보내기, 늦은 취소 기록, 노쇼 표시, 공지 삭제, 신고 조치)은 `ConfirmDialog`. 설명에 대상 이름과 결과를 적는다(문구는 앱과 같게, 각 Task에 적음).
- 줄이 사라지는 쓰기는 `awaitInvalidate`로 다시 받은 뒤 닫고 `returnFocus`로 제목(h1)에. 목록이 비면 마지막 페이지에서 `page-1`(`RequestTable` 56행 방식).
- 만드는 요청(벙 개설·복제, 공지 작성)이 `CLIENT_TIMEOUT`·`CLIENT_NETWORK`면 "이미 올라갔을 수 있어요. 목록을 새로고침해 확인한 뒤 다시 해 주세요."(앱 `createErrorMessage`와 같은 뜻)를 보인다.
- 화면 Task는 끝에 실제 로컬 API에 붙여 쿠키로 한 번 열어 본다: API `cd apps/api && ./gradlew bootRun --args='--server.port=18080'`(8080은 다른 프로젝트일 수 있으니 끄지 않는다), 웹 `API_ORIGIN=http://localhost:18080 pnpm dev`(3000), 코드 `POST http://localhost:18080/api/v1/dev/web-login-codes?userId=<ADMIN id>`. 확인용 데이터는 API를 끈 뒤 H2 Shell로 `apps/api/.data`에 넣는다(시각은 UTC 저장 → `DATEADD('HOUR',-9,CURRENT_TIMESTAMP)`, `meetups.source`는 `APP`·`IMPORT`만). 띄울 수 없으면 보고서에 적고 Task 11에서 모아 확인. 끝나면 서버를 끄고 포트가 비었는지 확인.

## Review Focus

1. 운영진 PC가 한국 시간대가 아니어도 벙 시각은 서울 시각으로 보내고 보인다(`2026-12-05` + `19:30` → `2026-12-05T19:30:00+09:00`, 종료가 시작보다 이르거나 같으면 다음 날). (Task 4 `kst` 테스트, Task 5 폼 테스트)
2. 화면을 연 사이 벙이 시작·종료·취소돼 수정·취소·내보내기가 409(`MEETUP_ALREADY_STARTED` 등) → API 메시지가 보이고 벙·신청자를 다시 받아 버튼이 지금 단계에 맞게 바뀐다. (Task 5·6 테스트)
3. 일괄 참석 표시가 404(다른 운영진이 그새 바꾼 게 아니라 목록이 낡은 경우)·409로 실패 → 아무것도 바뀌지 않았다는 메시지와 다시 받기, 고른 줄 비움. (Task 6 테스트)
4. 다른 운영진이 먼저 처리한 신고·문의 → 조치는 API 메시지를 보이고 목록을 다시 받아 그 항목이 사라지며, 마지막 페이지가 비면 앞 페이지로. (Task 8·9 테스트)
5. 만드는 요청이 응답 없이 끝남(타임아웃·네트워크) → 두 번 만들지 않게 "이미 올라갔을 수 있어요" 안내. (Task 5·7 테스트)

---

### Task 1: 잠금 충돌을 409로 (설계 결정 A 기준)

**Files:**
- Modify: `apps/api/src/main/java/com/theclimbingnight/common/ErrorCode.java`, `common/GlobalExceptionHandler.java`, `user/service/UserService.java`(교착 주석을 새 동작에 맞게), `.claude/skills/api-conventions/`의 에러 코드 표, `.claude/rules/api.md`(한 줄)
- Test: `apps/api/src/test/java/com/theclimbingnight/common/GlobalExceptionHandlerTest.java`(없으면 만든다), 탈퇴 경로 통합 테스트(기존 경합 테스트 파일 옆)

**Interfaces:**
- Produces: `ErrorCode.COMMON_CONFLICT_RETRY(HttpStatus.CONFLICT, "다른 처리와 겹쳤어요. 잠시 뒤 다시 시도해 주세요.")`. 처리기 `@ExceptionHandler(PessimisticLockingFailureException.class)` → 409 + `log.warn`(스택 없이 예외 클래스·메시지).

- [ ] **Step 1:** 실패 테스트.
  - 처리기: `CannotAcquireLockException`, `DeadlockLoserDataAccessException`을 던지는 핸들러(테스트 전용 컨트롤러나 목 서비스)를 MockMvc로 불러 409, `error.code == "COMMON_CONFLICT_RETRY"`, 메시지 위 문구.
  - 실제 DB: 한 트랜잭션이 운영진 행을 `FOR UPDATE`로 쥔 채, 탈퇴 재판정 경로가 잠금 대기 초과(테스트 프로필의 짧은 lock timeout)로 실패하면 응답이 409인지. H2의 잠금 대기 초과가 Spring에서 어떤 예외로 번역되는지 먼저 확인해 보고서에 적는다. `PessimisticLockingFailureException` 계열이 아니면(예: `JpaSystemException`·`PessimisticLockException`) 그 예외도 원인 사슬에 잠금 충돌이 있을 때만 같은 409로 보낸다.
- [ ] **Step 2:** `./gradlew test --tests '*GlobalExceptionHandler*'` 등으로 실패 확인.
- [ ] **Step 3:** 구현. `Exception` 처리기보다 구체적인 처리기로 둔다. `UserService` 교착 주석은 "롤백된 쪽은 409 COMMON_CONFLICT_RETRY를 받는다"로.
- [ ] **Step 4:** 문서. `api-conventions` 에러 코드 표에 한 줄, `api.md`에 "잠금 충돌(교착·대기 초과)은 공통 처리기가 409 `COMMON_CONFLICT_RETRY`로 바꾼다. 서비스에서 따로 잡지 않는다" 한 줄.
- [ ] **Step 5:** `./gradlew test` 통과 → 커밋 `Fix(api) : 잠금 충돌을 409 다시 시도로 응답`.

### Task 2: API 작은 것 셋과 앱 TTL

**Files:**
- Modify: `apps/api/.../auth/websession/WebSessionCookies.java`, `AdminWebCsrfGuard.java`, `WebLoginRateLimiter.java`, `meetup/controller/MeetupController.java`(`GET /meetups/{id}`), `auth/websession/dto/WebLoginCodeResponse.java`, `auth/websession/WebLoginCodes.java`, `apps/mobile/types/api/web-login.ts`, `apps/mobile/app/admin/web-login.tsx`, 설계 7-5 표 아래 `@AdminWebApi` 줄
- Test: 각 API 테스트(쿠키로 `GET /meetups/{id}` 200, 워커 프로필 컨텍스트에 세 빈 없음), `apps/mobile/app/admin/__tests__/web-login.test.tsx`(기존)

**Interfaces:**
- Produces: `WebLoginCodeResponse(String code, OffsetDateTime expiresAt, long expiresInSeconds)` — `expiresInSeconds`는 `WebLoginCodes.TTL.toSeconds()`(60). 앱 타입 `WebLoginCodeResponse { code; expiresAt; expiresInSeconds: number }`. `GET /meetups/{id}`는 `@AdminWebApi` + 기존 `@RequireRole(MEMBER)`(쿠키 세션은 ADMIN만 가지므로 운영진만 쿠키로 통과).

- [ ] **Step 1:** 실패 테스트.
  - 쿠키 세션으로 `GET /meetups/{id}` → 200, `participants`가 채워짐(ADMIN이므로).
  - 웹 애플리케이션이 아닌 컨텍스트(워커가 서블릿 없이 뜨는 방식을 먼저 확인; 워커도 서블릿이면 `ApplicationContextRunner`로 `WebApplicationType.NONE` 컨텍스트를 만들어) 세 빈이 없음.
  - 코드 발급 응답에 `expiresInSeconds: 60`.
  - 앱: `it('counts down from expiresInSeconds in the response')` — 응답 `expiresInSeconds: 30`이면 첫 표시 "30초", 30초 뒤 "새 코드 받기".
- [ ] **Step 2:** 실패 확인.
- [ ] **Step 3:** 구현. 세 클래스에 `@ConditionalOnWebApplication(type = Type.SERVLET)`. 이것들을 주입받는 빈(`AuthInterceptor`, 웹 세션 컨트롤러 등)이 비웹 컨텍스트에서도 깨지지 않는지 확인(같이 붙여야 하면 붙이고 보고). 앱은 `WEB_LOGIN_CODE_TTL_MS` 상수를 지우고 응답의 `expiresInSeconds * 1000`을 받은 시각부터 센다(기기 시계와 무관한 지금 방식 유지). 남은 초 상한도 그 값으로.
- [ ] **Step 4:** 설계 7-5 표 아래 "관리자 웹이 읽는 기존 API에 `@AdminWebApi`를 붙인 것"에 `GET /api/v1/meetups/{id}`(08)를 더한다.
- [ ] **Step 5:** API·모바일 테스트 통과 → 커밋 2개 `Fix(api) : 웹 전용 빈을 서블릿 앱에만 등록`, `Feat : 웹 로그인 코드 수명을 응답으로 전달`(+ 벙 상세 쿠키 허용은 앞 커밋 또는 `Feat(api) : 벙 상세를 관리자 웹에 허용`).

### Task 3: 웹 이월 정리

**Files:**
- Modify: `apps/web/components/admin/roster/CsvImport.tsx`, `members/MemberTable.tsx`, `requests/RequestTable.tsx`, `Rail.tsx`, `hooks/use-debounced-value.ts`, `members/MemberTable.tsx`·`roster/RosterTable.tsx`·`requests/RosterChoice.tsx`(상수 제거), `lib/korean.ts`
- Test: 각 `__tests__`

**Interfaces:**
- Produces: `export const SEARCH_DELAY_MS = 300; useDebouncedValue<T>(value: T, delayMs: number = SEARCH_DELAY_MS): T`. `objectParticle('')` → `'을(를)'`.

- [ ] **Step 1:** 실패 테스트.
  - `CsvImport`: `it('ignores a file picked by change while uploading and clears the input')` — 업로드 보류 중 `fireEvent.change(input, { target: { files: [other] } })` → 요청 1번뿐, 입력 `value`가 `''`, 결과가 나오면 첫 파일 결과. (드롭으로 들어온 파일도 change로 오므로 이 테스트가 "이름은 보이는데 상태는 null"을 덮는다.)
  - `MemberTable`: `it('goes back a page when the last page empties')` — 2페이지(page=1)에서 일괄 자격 해제 후 다시 받은 응답이 `items: []`, `totalPages: 1` → `page=0` 요청.
  - `RequestTable`: `it('hides bulk approve until the new page arrives')` — 페이지를 바꾸고 응답 보류 중(placeholder) 일괄 승인 버튼 없음(또는 비활성), 응답 뒤 그 페이지의 `bulkApprovable` 건수로 다시 보임.
  - `Rail`: `it('fits a 99+ badge inside the narrow rail')` — 건수 120 → "99+", 좁은 레일 클래스에서 배지가 레일 밖으로 넘지 않게 하는 클래스(아래 Step 3)를 단언.
  - `korean.test.ts`: `objectParticle('')` → `'을(를)'`.
  - `use-debounced-value` 테스트: 두 번째 인자 없이 300ms.
- [ ] **Step 2:** 실패 확인.
- [ ] **Step 3:** 구현.
  - `CsvImport.onPick`: 보류 중이면 `event.target.value = ''` 후 반환. `onClick` 주석을 사실대로: "올리는 중에는 선택 창을 열지 않는다. 고른 파일은 올리기를 누를 때 입력에서 비우므로, 막지 않으면 새 이름이 올리는 중인 파일처럼 보인다." (구현 뒤 실제 동작과 맞는지 다시 읽고 고친다.)
  - `MemberTable`: `RequestTable` 56행과 같은 렌더 중 `page-1`.
  - `RequestTable`: `query.isPlaceholderData`이면 `bulkCount`를 0으로 보고 버튼을 숨긴다.
  - `Rail` `NavBadge`: 좁은 레일(`max-lg`)에서 글자 크기·패딩을 줄이거나(`max-lg:text-[10px] max-lg:px-1`) 위치를 `-right-1`로 바꿔, 99+가 레일 폭(아이콘 칸) 안에 들어가게. 1280·900px 스크린샷으로 확인해 보고서에 남긴다.
  - 세 화면의 `SEARCH_DELAY_MS` 지역 상수를 지우고 훅 기본값을 쓴다.
- [ ] **Step 4:** `pnpm lint && pnpm typecheck && pnpm test` → 커밋 `Fix(web) : 관리자 웹 07 이월 항목 정리`.

### Task 4: 벙 목록 (`/admin/meetups`)과 공통 시각·단계

**Files:**
- Create: `apps/web/lib/meetup-stage.ts`, `apps/web/lib/admin-meetup-api.ts`, `apps/web/hooks/use-admin-meetups.ts`, `apps/web/components/admin/meetups/MeetupList.tsx`, `apps/web/app/admin/(console)/meetups/page.tsx`
- Modify: `apps/web/lib/kst.ts`, `apps/web/types/api/meetup.ts`(앱 `meetup.ts`·`attendance.ts`·`user.ts`에서 `MeetupResponse`, `MeetupDetailResponse`, `MeetupApplicationAdminResponse`, `MeetupWriteRequest`, `MeetupCopyRequest`, `MeetupApplicationStatus`, `AttendanceResult`, `AttendanceResponse`, `MyApplicationResponse`, `ParticipantResponse`과 `MeetupSummaryResponse.myStatus` 복사), `apps/web/components/admin/nav.ts`
- Test: `apps/web/lib/__tests__/kst.test.ts`, `meetup-stage.test.ts`, `apps/web/components/admin/meetups/__tests__/MeetupList.test.tsx`

**Interfaces:**
- Produces:
  - `kst.ts`: `kstToIso(date: string, time: string): string` → `'YYYY-MM-DDTHH:MM:00+09:00'`, `isoToKst(iso: string): { date: string; time: string }`, `monthRange(month: string): { from: string; to: string }`(`'2026-02'` → `2026-02-01`~`2026-02-28`), `addMonths(month: string, n: number): string`, `currentMonthKst(now?: Date): string`.
  - `meetup-stage.ts`: 앱 `lib/meetup-status.ts`와 같은 규칙의 `meetupStage(meetup: { status; startsAt; endsAt }, now?: number): 'CANCELED'|'UPCOMING'|'ONGOING'|'ENDED'` 와 `STAGE_LABEL`(앱 문구 그대로).
  - `adminMeetupApi`: `list(from, to)`, `get(id)`, `applications(id)`, `create(body: MeetupWriteRequest)`, `update(id, body)`, `cancel(id)`, `copy(id, body: MeetupCopyRequest)`, `remove(applicationId)`, `recordLateCancel(applicationId)`, `correct(attendanceId, result)`, `correctMany(meetupId, attendanceIds, result)`.
  - 쿼리 키: 목록 `['admin','meetups','list',month]`, 상세 `['admin','meetups',id]`, 신청자 `['admin','meetups',id,'applications']`. 벙 쓰기는 `['admin','meetups']`와 `['admin','todo']`를 무효화.
  - `nav.ts` 묶음 `'운영'` 맨 앞에 `{ href: '/admin/meetups', label: '벙', icon: CalendarDotsIcon }`.

- [ ] **Step 1:** 실패 테스트.
  - `kst`: `kstToIso('2026-12-05','19:30')` → `'2026-12-05T19:30:00+09:00'`; `isoToKst('2026-12-05T10:30:00Z')` → `{date:'2026-12-05', time:'19:30'}`; `isoToKst('2026-12-05T16:00:00Z')` → `{date:'2026-12-06', time:'01:00'}`; `monthRange('2026-02')`, `monthRange('2028-02')`(29일), `addMonths('2026-12', 1)` → `'2027-01'`.
  - `meetup-stage`: 앱 테스트가 있으면 같은 경우를 옮기고, 없으면 취소·시작 전·진행 중·끝남·`endsAt` null 각 1개.
  - `MeetupList`: `it('loads this month in Seoul time')` — `now` 2026-12-31T16:00Z(서울 1월 1일) → `/meetups?from=2027-01-01&to=2027-01-31`. `it('moves between months')` — "이전 달" → 12월 범위. `it('shows date, title, place, people and stage')` — `confirmedCount 8 / capacity 12, waitlistCount 2` → "8/12 · 대기 2", `capacity null` → "8명", 취소된 벙은 "취소됨"으로 흐리게. 줄 링크 `/admin/meetups/{id}`. `it('links to new meetup')` — `/admin/meetups/new`. 빈 상태 "이 달에 연 벙이 없어요 — 새 벙을 열어 보세요."
- [ ] **Step 2:** 실패 확인.
- [ ] **Step 3:** 구현. 표는 `DataTable`(정렬 없음, 고르기 없음). 제목 `벙 {YYYY}년 {M}월`(h1). 달 이동 버튼 두 개 + "이번 달".
- [ ] **Step 4:** `pnpm lint && pnpm typecheck && pnpm test`. 로컬 API에 붙여 열어 보기.
- [ ] **Step 5:** 커밋 `Feat(web) : 관리자 벙 목록 추가`.

### Task 5: 벙 개설·수정·복제·취소

**Files:**
- Create: `apps/web/lib/meetup-form.ts`, `apps/web/components/admin/meetups/MeetupForm.tsx`, `MeetupCopyForm.tsx`, `apps/web/app/admin/(console)/meetups/new/page.tsx`, `[id]/edit/page.tsx`, `[id]/copy/page.tsx`
- Test: `apps/web/lib/__tests__/meetup-form.test.ts`, `apps/web/components/admin/meetups/__tests__/MeetupForm.test.tsx`, `MeetupCopyForm.test.tsx`

**Interfaces:**
- Consumes: Task 4 `adminMeetupApi`, `kstToIso`, `isoToKst`, `meetupStage`.
- Produces: `meetup-form.ts` — 앱 `lib/meetup-form.ts`와 같은 규칙: `MeetupFormValues { title; placeName; date; startTime; endTime; capacity: string; lateCancelHours: string; participantsVisible: boolean; description }`, `validateMeetupForm(values): Partial<Record<keyof MeetupFormValues, string>>`, `toWriteRequest(values): MeetupWriteRequest`(종료 ≤ 시작이면 다음 날, 설명 공백이면 null), `endsNextDay(values): boolean`. 시각 입력은 `<input type="time">`(`HH:MM`)이라 앱의 네 자리 규칙은 옮기지 않는다.

- [ ] **Step 1:** 실패 테스트.
  - `meetup-form`: 문구 앱과 같게 — "제목을 입력해 주세요.", "장소를 입력해 주세요.", "정원은 1명에서 500명까지예요.", "0시간에서 168시간까지예요."; 시작·종료 시각이 비면 "시각을 골라 주세요."; `startTime 19:30, endTime 01:00` → `endsAt` 다음 날 `01:00:00+09:00`, `endsNextDay` true; 같은 시각 → 다음 날(정확히 24시간).
  - `MeetupForm`(새 벙): 기본값 날짜 오늘(서울), 늦은 취소 24, 명단 공개 켬. "벙 열기" → `POST /meetups` 본문 단언 → 성공 시 `/admin/meetups/{새 id}`로 이동. 다음 날 종료면 "다음 날 01:00에 끝나요." 표시. 400 `MEETUP_START_IN_PAST` 메시지 표시. `CLIENT_TIMEOUT` → Global Constraints의 "이미 올라갔을 수 있어요" 문구.
  - `MeetupForm`(수정): `GET /meetups/7`의 값으로 채움(`isoToKst`), "저장" → `PUT /meetups/7`, 이동 `/admin/meetups/7`. 단계가 UPCOMING이 아니면 폼 대신 "시작했거나 끝난 벙은 고칠 수 없어요."와 상세 링크. 409 `MEETUP_ALREADY_STARTED` → 메시지 + 벙 다시 받기.
  - `MeetupCopyForm`: 안내 "제목, 장소, 정원, 설명은 그대로 두고 날짜만 새로 골라요.", 기본 날짜 원본 + 7일(지났으면 오늘), 시각은 원본 그대로, "이 날짜로 열기" → `POST /meetups/7/copy {startsAt, endsAt}`, 이동 `/admin/meetups/{새 id}`. 가져온 벙(`capacity === null`)이면 "가져온 벙은 복제할 수 없어요."
- [ ] **Step 2:** 실패 확인.
- [ ] **Step 3:** 구현. 필드 순서는 앱과 같음(제목, 장소, 날짜, 시작, 종료, 정원, 늦은 취소 기준 "시작 몇 시간 전", 신청자 명단 공개 "끄면 동호회원에게는 인원만 보여요.", 설명(선택, 5000)). `maxLength`는 API 제약과 같게. 취소는 Task 6 상세 화면에 있다.
- [ ] **Step 4:** `pnpm lint && pnpm typecheck && pnpm test`. 로컬에서 개설 → 수정 → 복제.
- [ ] **Step 5:** 커밋 `Feat(web) : 관리자 벙 개설·수정·복제 추가`.

### Task 6: 벙 상세 — 신청자·참석 보정·일괄 표시·취소 (`/admin/meetups/[id]`)

**Files:**
- Create: `apps/web/components/admin/meetups/MeetupDetail.tsx`, `ApplicationTable.tsx`, `AttendanceBulkActions.tsx`, `apps/web/hooks/use-admin-meetup.ts`, `apps/web/app/admin/(console)/meetups/[id]/page.tsx`
- Modify: `apps/web/components/ui/DataTable.tsx`(아래 `isSelectable`이 없으면)
- Test: `apps/web/components/admin/meetups/__tests__/MeetupDetail.test.tsx`, `ApplicationTable.test.tsx`, `AttendanceBulkActions.test.tsx`, `apps/web/components/ui/__tests__/DataTable.test.tsx`

**Interfaces:**
- Consumes: Task 4 API·키·`meetupStage`, `parseId`, `ReasonDialog`은 쓰지 않음(사유 없음).
- Produces: `DataTable`에 `isSelectable?: (row: T) => boolean`(없으면 모두 고를 수 있음; 고를 수 없는 줄은 체크박스 비활성, 머리글 체크박스는 고를 수 있는 줄만 대상). 결과 문구 `ATTENDANCE_LABEL = { ATTENDED: '참석', EXCUSED: '불참', NO_SHOW: '노쇼' }`.

- [ ] **Step 1:** 실패 테스트.
  - `MeetupDetail`:
    - `it('shows the meetup and actions for its stage')` — UPCOMING: "수정"(`/admin/meetups/7/edit`), "복제"(`/copy`, `capacity` null이면 없음), "벙 취소". ENDED: 복제만. CANCELED: 복제만, "취소된 벙" 표시.
    - `it('cancels after confirming')` — 확인 버튼 "벙 취소 확정", 설명 "{제목} — 신청한 사람 모두에게 취소 알림이 가고 되돌릴 수 없어요." → `POST /meetups/7/cancel`, 벙·신청자 다시 받기.
    - `it('refetches when the meetup already started')` — 취소가 409 `MEETUP_ALREADY_STARTED` → 토스트 "이미 시작한 벙입니다.", 벙 다시 받기.
    - `it('shows not found for an invalid id')` — `'abc'` 요청 없이, 404 뒤 "벙을 찾을 수 없어요"와 `/admin/meetups` 링크.
  - `ApplicationTable`:
    - `it('groups confirmed, waitlisted and canceled')` — 머리글 "확정 N", "대기 N", "취소·내보냄 N", 앱 순서 유지.
    - `it('shows penalty history and late cancel')` — "블랙리스트 2회 (최근 3개월 1회)" 링크 `/admin/penalties/{rosterMemberId}`, `lateCancel` "늦은 취소"(danger), "사유: …", `REMOVED` "내보냄".
    - `it('removes after confirming')` — UPCOMING의 확정·대기 줄만 "내보내기", 확인 "내보내기 확정"·"{소모임 닉네임} — 내보내면 이 벙에 다시 신청할 수 없어요." → `POST /meetup-applications/31/remove`.
    - `it('records a late cancel once')` — `lateCancel && !lateCancelPenalized && 벙 취소 아님`일 때만 "블랙리스트에 기록", 확인 "기록 확정"·"늦은 취소로 블랙리스트에 1회 기록돼요." → `POST /meetup-applications/31/penalties`; 기록된 줄은 "블랙리스트에 기록했어요". 409 `PENALTY_ALREADY_EXISTS` 메시지.
    - `it('corrects one attendance and confirms no-show')` — 줄의 `Segmented`(참석·불참·노쇼): 불참 → 바로 `PUT /attendances/55 {"result":"EXCUSED"}`; 노쇼 → 확인 "노쇼 확정"·"{닉네임} — 블랙리스트에 1회 기록돼요." 뒤 전송.
    - `it('says attendance is being prepared')` — 끝난 벙의 확정자 `attendanceId` null → "참석 기록을 준비하고 있어요".
    - `it('runs one action per row at a time')` — 한 줄의 요청 보류 중 그 줄 버튼 `aria-disabled`, 다른 줄은 됨.
  - `AttendanceBulkActions`:
    - `it('selects only rows with an attendance record')` — `isSelectable`로 기록 없는 줄 비활성.
    - `it('marks selected as no-show after confirming')` — 3명 고름 → BulkBar "노쇼로 표시" → 확인 설명 "{이름들}을 노쇼로 바꿔요. 한 명마다 블랙리스트에 1회 기록돼요." → `PUT /meetups/7/attendances {"attendanceIds":[55,56,57],"result":"NO_SHOW"}`(id 오름차순), 성공 토스트 "3명을 노쇼로 바꿨어요", 고른 줄 비움, 초점 제목.
    - `it('marks attended or excused without confirming')` — "참석으로 표시"·"불참으로 표시"는 확인 없이 보낸다(노쇼였던 줄의 블랙리스트 취소는 API가 함). 100명 넘게 고르면 버튼 비활성 + "한 번에 100명까지 바꿀 수 있어요."
    - `it('reports an all-or-nothing failure')` — 404 → 오류 토스트 "아무도 바뀌지 않았어요. {API 메시지}", 신청자 다시 받기, 고른 줄 비움.
  - `DataTable`: `it('skips rows that are not selectable')`.
- [ ] **Step 2:** 실패 확인.
- [ ] **Step 3:** 구현. 위쪽: 제목(h1, `returnFocus` 대상), 시각(`formatDateTime`), 장소, 정원, 늦은 취소 기준, 명단 공개 여부, 설명(`Markdown`이 아닌 일반 텍스트 줄바꿈 유지), 단계별 버튼. 아래: 신청자 표 3묶음(확정 묶음만 고르기 가능). 쓰기 성공·실패 모두 `['admin','meetups',id]`·`['admin','meetups',id,'applications']`를 다시 받는다(`awaitInvalidate`).
- [ ] **Step 4:** `pnpm lint && pnpm typecheck && pnpm test`. 로컬: H2로 끝난 벙과 확정자를 넣고 자동 참석 기록(1분)이 생긴 뒤 일괄 노쇼 → 블랙리스트 화면에 기록 → 참석으로 되돌림 → 기록 취소됨. 처리할 일의 "최근 끝난 벙" 링크가 이 화면으로 열리는지.
- [ ] **Step 5:** 커밋 `Feat(web) : 관리자 벙 상세와 참석 일괄 표시 추가`.

### Task 7: 공지 (`/admin/notices`, `/new`, `/[id]`)

**Files:**
- Create: `apps/web/lib/admin-notice-api.ts`, `apps/web/hooks/use-admin-notices.ts`, `apps/web/components/admin/notices/NoticeTable.tsx`, `NoticeEditor.tsx`, `apps/web/app/admin/(console)/notices/page.tsx`, `new/page.tsx`, `[id]/page.tsx`
- Modify: `apps/web/types/api/notice.ts`(`NoticeRequest`), `nav.ts`
- Test: `apps/web/components/admin/notices/__tests__/NoticeTable.test.tsx`, `NoticeEditor.test.tsx`

**Interfaces:**
- Produces: `adminNoticeApi.list(page)`, `get(id)`, `create(body)`, `update(id, body)`, `remove(id)`(조회도 `adminFetch` — 공개 API라 쿠키는 무시되지만 한 경로로). 쿼리 키 `['admin','notices',...]`. 쓰기는 `['admin','notices']`와 공개 공지 키(`hooks/use-notices.ts`의 키)를 무효화. `nav.ts` `'운영'`에 `{ href: '/admin/notices', label: '공지', icon: MegaphoneIcon }`.

- [ ] **Step 1:** 실패 테스트.
  - `NoticeTable`: 고정 공지 "고정" 배지, 게시 시각 `formatDateTime`, 줄 링크 `/admin/notices/{id}`, "새 공지" 링크, 빈 상태 "아직 공지가 없어요 — 새 공지를 올리면 앱 홈에 보여요.", 50개 페이지.
  - `NoticeEditor`(새 글): 맨 위 "올리면 회원에게 알림이 가요.", 제목(`maxLength` 100)·본문(10000)·"맨 위에 고정", "미리보기" 탭이 `Markdown`으로 그림(본문 `**굵게**` → `<strong>`), "올리기" → `POST /notices`, 이동 `/admin/notices/{id}`, 빈 제목·본문이면 버튼 비활성. `CLIENT_TIMEOUT` → "이미 올라갔을 수 있어요" 문구.
  - `NoticeEditor`(수정): 값 채움, 안내 "고쳐도 알림은 다시 가지 않아요.", "저장" → `PUT /notices/3`. "삭제" → 확인 "공지 삭제 확정"·"{제목} — 지운 공지는 되돌릴 수 없어요." → `DELETE /notices/3` → `/admin/notices`. 저장 중 삭제 버튼 `aria-disabled`(서로 배타).
- [ ] **Step 2:** 실패 확인.
- [ ] **Step 3:** 구현.
- [ ] **Step 4:** `pnpm lint && pnpm typecheck && pnpm test`. 로컬: 작성 → 공개 `/app/notices`에 보임 → 수정 → 삭제.
- [ ] **Step 5:** 커밋 `Feat(web) : 관리자 공지 화면 추가`.

### Task 8: 문의 (`/admin/inquiries`, `/[id]`)

**Files:**
- Create: `apps/web/types/api/inquiry.ts`(앱 복사), `apps/web/lib/admin-inquiry-api.ts`, `apps/web/hooks/use-admin-inquiries.ts`, `apps/web/components/admin/inquiries/InquiryTable.tsx`, `InquiryDetail.tsx`, `apps/web/app/admin/(console)/inquiries/page.tsx`, `[id]/page.tsx`
- Modify: `nav.ts`, `Rail.tsx`(배지)
- Test: `apps/web/components/admin/inquiries/__tests__/InquiryTable.test.tsx`, `InquiryDetail.test.tsx`, Rail 테스트

**Interfaces:**
- Produces: `adminInquiryApi.list(status: 'OPEN'|'ANSWERED', page)`, `get(id)`, `answer(id, answer)`. 키 `['admin','inquiries',...]`. 답변은 `['admin','inquiries']`, `['admin','todo']`를 무효화. `AdminNavItem.badge`에 `'inquiries'`(처리할 일의 `['admin','todo','inquiries']`를 레일도 읽도록 `use-admin-todo`에 `useOpenInquiryCount` 분리). `nav.ts` `'운영'`에 `{ href: '/admin/inquiries', label: '문의', icon: ChatCircleTextIcon, badge: 'inquiries' }`.

- [ ] **Step 1:** 실패 테스트.
  - `InquiryTable`: 기본 `Segmented` "답변 대기"(`/inquiries?status=OPEN&page=0&size=50`), "답변 완료" → `status=ANSWERED&page=0`; 열 제목·문의한 사람(`nickname` null → "탈퇴한 회원")·받은 시각; 줄 링크; 빈 상태 "답할 문의가 없어요" / "답한 문의가 없어요".
  - `InquiryDetail`: 첫 답변 안내 "보내면 문의한 사람에게 알림이 가요.", 버튼 "답변 보내기"(빈 값 비활성, `maxLength` 2000, 앞뒤 공백 제거) → `PUT /inquiries/9/answer {"answer":"…"}` → 성공 토스트 "답변을 보냈어요", 목록 키 무효화; 답한 문의는 기존 답변이 채워지고 안내 "답변을 고쳐도 알림은 다시 가지 않아요.", 버튼 "답변 고치기". 잘못된 id·404 처리(Task 6과 같은 모양).
  - Rail: 문의 배지 "문의 2건".
- [ ] **Step 2~4:** 실패 확인 → 구현 → `pnpm lint && pnpm typecheck && pnpm test`, 로컬(H2로 문의 1건) 답변 → 처리할 일 건수 줄어듦.
- [ ] **Step 5:** 커밋 `Feat(web) : 관리자 문의 화면 추가`.

### Task 9: 신고 (`/admin/reports`)

**Files:**
- Create: `apps/web/types/api/moderation.ts`(앱 복사, 참조 타입 `PostResponse`·`PostAuthorResponse`·`ReportDmMessageResponse` 등은 `types/api/post.ts`·`dm.ts`로 필요한 것만 복사), `apps/web/lib/report-actions.ts`, `apps/web/lib/admin-report-api.ts`, `apps/web/hooks/use-admin-reports.ts`, `apps/web/components/admin/reports/ReportList.tsx`, `ReportCard.tsx`, `apps/web/app/admin/(console)/reports/page.tsx`
- Modify: `nav.ts`, `Rail.tsx`
- Test: `apps/web/lib/__tests__/report-actions.test.ts`, `apps/web/components/admin/reports/__tests__/ReportList.test.tsx`

**Interfaces:**
- Produces: `report-actions.ts` — 앱 `components/admin/ReportTargetRow.tsx`의 `actionsOf`·상태 라벨·배지 라벨을 그대로 옮긴 `reportActions(target): { action: ReportTargetAction; label: string; danger: boolean }[]`, `TARGET_STATUS_LABEL`, `TARGET_TYPE_LABEL`, `REASON_LABEL`(앱 쪽 출처 그대로). 키 `['admin','reports',page]`, 조치는 `['admin','reports']`·`['admin','todo']` 무효화(`awaitInvalidate`). `badge: 'reports'`, `nav.ts` `'운영'`에 `{ href: '/admin/reports', label: '신고', icon: FlagIcon, badge: 'reports' }`.

- [ ] **Step 1:** 실패 테스트.
  - `report-actions`: 앱의 `actionsOf` 경우를 모두 옮긴다(USER → 사진 내리기·자기소개 지우기·둘 다·기각, 공개 글 → 숨기기·기각, 숨긴 글 → 복원·기각, DELETED·DRAFT·FAILED → 기각만). 앱에 테스트가 있으면 같은 표를 쓴다.
  - `ReportList`: `/report-targets?page=0&size=20`; 카드에 종류 배지("게시물"·"댓글"·"사용자"·"DM"), 상태 라벨, 신고 수, 사유 요약, 상세 사유 3개 + "외 N건", 마지막 신고 시각. 게시물은 사진(`post` 미디어 썸네일, 숨긴 글은 `quarantineUrls`), 댓글은 본문·작성자, 사용자는 프로필 사진·닉네임·자기소개, DM은 앞뒤 맥락(신고된 메시지 강조). `cleanupFailed` → danger 테두리와 "사진 정리에 실패했어요. 공개 사본이 남아 있을 수 있어요."
  - 조치: 버튼 → 확인 "{label} 확정", 설명 "{종류} 신고 {N}건을 처리해요." → `POST /report-targets/POST/12/actions {"action":"HIDE"}` → 다시 받아 카드 사라짐, 초점 제목. 400·409 → 메시지 + 다시 받기. 마지막 페이지가 비면 `page-1`.
  - 빈 상태 "처리할 신고가 없어요".
  - Rail: 신고 배지.
- [ ] **Step 2~4:** 실패 확인 → 구현(이미지는 `<img>` + `alt`, 크기 고정, `loading="lazy"`; Next `Image`는 R2 도메인 설정이 필요하니 쓰지 않는다. lint가 `<img>`를 막으면 그 규칙만 이 파일에서 근거 주석과 함께 끈다) → `pnpm lint && pnpm typecheck && pnpm test`. 로컬: H2로 댓글·사용자 신고 1건씩 넣어 기각·자기소개 지우기.
- [ ] **Step 5:** 커밋 `Feat(web) : 관리자 신고 화면 추가`.

### Task 10: 앱 설정 (`/admin/settings`)

**Files:**
- Create: `apps/web/components/admin/settings/SettingsForm.tsx`, `apps/web/app/admin/(console)/settings/page.tsx`
- Modify: `apps/web/lib/app-setting-api.ts`(`update(body)` — `adminFetch` PUT), `apps/web/types/api/app-setting.ts`(`AppSettingsUpdateRequest`), `nav.ts`
- Test: `apps/web/components/admin/settings/__tests__/SettingsForm.test.tsx`

**Interfaces:**
- Produces: `appSettingApi.update(body: AppSettingsUpdateRequest)`. 키 `['admin','settings']`, 저장은 이것과 공개 키(`hooks/use-app-settings.ts`)를 무효화. `nav.ts` `'운영'` 맨 끝(운영진 다음)에 `{ href: '/admin/settings', label: '앱 설정', icon: GearSixIcon }`.

- [ ] **Step 1:** 실패 테스트: 두 칸("소모임 가입 링크", "스마트스토어 링크") 현재 값으로 채움; `https://`로 시작하지 않거나 공백이 있으면 저장 전 "https://로 시작하는 주소를 넣어 주세요."; 빈 칸은 `null`로(안내 "비우면 앱에서 이 링크가 보이지 않아요."); `PUT /app-settings {"somoimJoinUrl":"https://…","smartstoreUrl":null}`; 성공 토스트 "저장했어요"; 400 `fields` 메시지 표시.
- [ ] **Step 2~4:** 실패 확인 → 구현(`maxLength` 500) → `pnpm lint && pnpm typecheck && pnpm test`, 로컬 저장 → 공개 소개 페이지 링크 바뀜.
- [ ] **Step 5:** 커밋 `Feat(web) : 관리자 앱 설정 화면 추가`.

### Task 11: 브라우저 확인과 문서·배포 문서

**Files:**
- Modify: `deploy/README.md`(1-6), `docs/architecture.md`(9장 관리자 웹 줄이 08 경로를 다 담는지), `.claude/rules/web.md`, 설계 문서(7-5 줄, 15장 아래에 "계획 08에서 정한 것"), 확인 중 고칠 파일과 테스트
- Test: 고친 것의 테스트

- [ ] **Step 1:** 로컬에서 띄운다(Global Constraints 방법). H2 확인용 데이터: 다가오는 벙 1, 끝난 벙 1(확정자 3), 취소된 벙 1, 문의 1, 신고 2. 넣은 SQL을 보고서에 남긴다.
- [ ] **Step 2:** Playwright로 확인하고 스크린샷을 scratchpad에 남긴다.
  - 벙: 목록 달 이동 → 개설 → 수정 → 복제 → 취소. 끝난 벙에서 일괄 노쇼 → 블랙리스트 화면 → 참석으로 되돌림.
  - 공지 작성·미리보기·수정·삭제, 문의 답변, 신고 기각·숨기기, 앱 설정 저장.
  - 처리할 일 카드 세 개와 최근 벙 링크가 모두 08 화면으로 열림(404 없음).
  - 레일 배지(승인 대기·문의·신고) 99+ 포함, 폭 1280·900·700px, 라이트·다크, `prefers-reduced-motion: reduce`, 키보드만으로 신청자 고르기 → 일괄 막대 → 확인 → 초점 제목.
  - 네트워크 탭에 401 없음.
  - 브라우저 시간대를 `America/Los_Angeles`로 바꿔(`browser.newContext({ timezoneId })`) 벙 개설 → 목록·상세의 시각이 서울 시각 그대로인지(Review Focus 1).
- [ ] **Step 3:** `deploy/README.md` 1-6의 "배포 뒤 확인"을 08까지 반영해 한 목록으로: 코드 교환 쿠키 속성, 다른 출처 POST 403, 우리 화면 쓰기 200, 운영 flyway V17 validate, `docker stats`로 web 256MB 안, 관리자 화면 첫 로드(`/admin` HTML이 `X-Robots-Tag: noindex`·`Cache-Control: no-store`), 잠금 충돌이 409로 오는지는 로그에서 `COMMON_CONFLICT_RETRY` warn으로 본다. 운영 확인은 소셜 로그인 키를 채운 뒤(8장)라는 점을 그대로 둔다. 새 환경변수·컨테이너 없음을 확인한다(있으면 CLAUDE.md의 환경변수 5곳 규칙).
- [ ] **Step 4:** `.claude/rules/web.md`에 한 줄씩: 벙 시각은 `kstToIso`·`isoToKst`로만(기기 시간대 금지), 만드는 요청의 응답 없음은 "이미 올라갔을 수 있어요", 고를 수 없는 줄은 `DataTable isSelectable`, 앱과 같은 화면 규칙(단계·신고 조치)은 앱 파일을 출처로 옮기고 출처를 주석에 적는다.
- [ ] **Step 5:** 고친 것이 있으면 테스트를 더하고 세 앱 검사. 서버를 모두 끄고 포트 확인.
- [ ] **Step 6:** 커밋. 코드 수정 `Fix(web) : <무엇>`, 문서 `Docs : 관리자 웹 운영 화면 규칙과 배포 확인 추가`.

## 이 계획에서 하지 않는 것

- 운영 서버에서의 실제 확인(소셜 로그인 키가 비어 운영 앱 로그인이 안 됨) — 배포 문서의 확인 목록으로 남긴다.
- 앱(`apps/mobile`) 운영진 화면 변경(웹 로그인 TTL 한 곳 제외).
- 신청자 CSV 파일 내보내기(API 없음, 설계에도 없음).
- `api.md` 38행 문구 수정 — revise-claude-md 단계에서 한다(메모리 이월 원문).
