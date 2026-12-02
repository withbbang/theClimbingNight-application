# 관리자 웹 회원 화면 (계획 07) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 관리자 웹에 회원 큰 표·등급 변경, 운영진, 승인 대기, 명부·CSV, 블랙리스트 화면을 만들고, 계획 06에서 넘긴 공통 부품 보강을 먼저 끝낸다.

**Architecture:** 07이 부르는 API는 모두 이미 있다(계획 05·기존). 새 API는 만들지 않는다. 화면은 `app/admin/(console)/` 아래 클라이언트 컴포넌트, 조회는 TanStack Query + `adminFetch`, 쓰기는 `useAdminMutation`, 표는 `components/ui/DataTable`, 고르기는 `BulkBar`, 되돌리기 어려운 동작은 `ConfirmDialog`. 도메인 규칙(누가 승급 가능한지 등)은 API가 판정하고, 웹은 버튼을 켜고 끄는 보조 판단만 한다.

**Tech Stack:** Next.js 16.4 App Router, React 19.3, TanStack Query 5, Tailwind 4, `motion/react`, Vitest + Testing Library, `@phosphor-icons/react`.

**Spec:** `docs/superpowers/specs/2026-12-02-phase3-admin-web-design.md` (2장, 6장, 7-1·7-3, 9-1·9-3, 13장, 14장의 07)

**이어받는 것:** 계획 06(`docs/superpowers/plans/2026-12-02-phase3-06-admin-web-base.md`)의 부품과 그 최종 리뷰에서 넘긴 항목. 06 작업 기록 사본: `/private/tmp/claude-501/-Users-gim-yeongseon-Desktop-code-theClimbingNight-application/d66bf001-8edc-44d3-8c14-b6fa2921907d/scratchpad/plan06-ledger.md`(지워졌으면 이 계획의 Task 1·2 목록이 정본).

## Global Constraints

- 작업 폴더 `apps/web`. 명령: `pnpm lint`, `pnpm typecheck`, `pnpm test`. 패키지 매니저는 pnpm만(npm·npx·yarn 금지). 새 의존성 없음.
- 관리자 API는 `adminFetch`(`lib/api.ts`)로만 부른다. 응답 타입은 `types/api/`에 백엔드 DTO 이름 그대로(앱 `apps/mobile/types/api/`와 같은 이름, 복사).
- 색은 `app/globals.css` 변수만(코드에 hex·`rgb()`·Tailwind 팔레트 색 금지). 레일 계열 면에는 `.on-rail`. 위험 버튼은 `adminDangerButtonClass`.
- 움직임은 `transform`·`opacity`만, 루트 `MotionConfig reducedMotion="user"`를 따른다.
- 표: 페이지 크기 50, 서버 정렬, 정렬 머리글은 `<button>` + `aria-sort`, 숫자 열 `tabular-nums`, 검색은 입력 멈춘 뒤 300ms.
- 되돌리기 어려운 동작(강등, 자격 해제, 거절, 블랙리스트 기록 취소, 일괄 승인)은 `ConfirmDialog`를 거치고 설명에 대상 이름과 결과를 적는다.
- 상태 문구: 첫 로딩은 줄 모양 자리 표시(`DataTable` 로딩 줄 또는 `QueryState`), 빈 상태는 다음 할 일 안내, 오류는 API `message` 그대로 + 다시 시도.
- 날짜·시각 표시는 `lib/kst.ts`(`formatDate`, `formatDateTime`)만.
- 커밋: `.gitmessage.txt` 형식 `Type(scope) : 제목`(50자 이내), 마지막 줄 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. 커밋 전 `pnpm lint && pnpm typecheck && pnpm test` 통과.
- `.env*` 파일은 읽지도 고치지도 않는다.
- 화면 Task는 끝에 **실제 로컬 API에 붙여 쿠키로 한 번 열어 본다**(mockServer 테스트로는 쿠키를 받지 않는 API의 401을 못 본다). 방법은 Task 8 Step 1과 같다. API를 띄울 수 없으면 그 사실을 보고서에 적고 넘어간다(Task 8에서 모아 확인).

## Review Focus

1. 여러 명을 골라 등급을 바꾸거나 자격 해제할 때 일부만 실패(본인·마지막 운영진·이미 바뀜) → 나머지는 처리되고, 실패한 이름과 API 메시지가 보이고, 표가 다시 받아진다. (Task 3 테스트)
2. 승인·거절·강등으로 줄이 표에서 사라질 때 → 키보드 초점이 `body`로 빠지지 않고 표 제목으로 간다. 고른 목록에서도 빠진다. (Task 2 `returnFocus`, Task 3·5 테스트)
3. 검색어·기간·등급·정렬·페이지를 바꿀 때 → 페이지는 0으로, 고른 줄은 비워진다(다른 페이지 줄을 보이지 않는 채로 바꾸는 일이 없게). (Task 3 테스트)
4. CSV가 UTF-8이 아님·머리글 없음·5,000행 초과·1MB 초과·csv가 아님 → API 메시지 그대로(1MB 초과는 보내기 전에 웹이 막음), 결과 표의 빈 목록은 "없어요"로. (Task 6 테스트)
5. 다른 운영진이 먼저 처리한 승인 신청(409 `MEMBERSHIP_REQUEST_ALREADY_REVIEWED`) → 메시지를 보이고 목록을 다시 받아 그 줄이 사라진다. (Task 5 테스트)

---

### Task 1: 로그인이 살아 있을 때의 401 알리기

06 최종 리뷰에서 넘긴 문제다. 쿠키를 받지 않는 API의 401을 이제 로그인으로 보내지 않는데, 쓰기는 알림이 없고 조회는 "로그인이 필요해요."를 보여 준다.

**Files:**
- Modify: `apps/web/hooks/use-admin-mutation.ts`, `apps/web/components/admin/AdminShell.tsx`, `apps/web/lib/error-message.ts`
- Test: `apps/web/hooks/__tests__/use-admin-mutation.test.tsx`, `apps/web/components/admin/__tests__/AdminShell.test.tsx`, `apps/web/lib/__tests__/error-message.test.ts`(없으면 만든다)

**Interfaces:**
- Produces: `errorMessage(error)`가 `AUTH_REQUIRED`일 때 `'이 화면에서 쓸 수 없는 요청이에요. 페이지를 새로 고친 뒤 다시 해 주세요.'`를 돌려준다(진짜 만료면 셸이 어차피 로그인으로 보낸다). `useAdminMutation`은 401에도 오류 토스트를 띄운다(무효화는 지금처럼 건너뜀).

- [ ] **Step 1:** 실패 테스트 3개.
  - `error-message.test.ts`: `it('explains a refused request instead of asking to log in')` — `errorMessage(new ApiError('AUTH_REQUIRED', '로그인이 필요해요.', 401))`가 위 문구.
  - `use-admin-mutation.test.tsx`: `it('shows an error toast on 401 without invalidating')` — 401로 실패하면 `role="alert"` 토스트에 위 문구, `invalidateQueries` 미호출.
  - `AdminShell.test.tsx`: `it('keeps the session and shows the error when a write gets 401 but me is fine')` — `POST /x` 401, `/users/me` 200 → `router.replace` 미호출, 토스트에 위 문구.
- [ ] **Step 2:** `pnpm test`로 3개 실패 확인.
- [ ] **Step 3:** 구현. `errorMessage`에 `isAuthRequired` 분기, `useAdminMutation.onError`에서 401 제외 조건 삭제. `AdminShell`은 바꿀 것이 없으면 그대로 둔다(토스트는 훅이 띄운다). 공개 페이지는 401을 받지 않으므로(`@PublicApi`가 무효 쿠키를 무시) 문구 변경의 영향이 없음을 `lib/error-message.ts` 주석 한 줄로 남긴다.
- [ ] **Step 4:** `pnpm lint && pnpm typecheck && pnpm test` 통과.
- [ ] **Step 5:** 커밋 `Fix(web) : 세션이 살아 있을 때의 401 알리기`.

### Task 2: 공통 부품 보강

06 리뷰에서 07로 넘긴 부품 문제를 화면이 쓰기 전에 고친다.

**Files:**
- Modify: `apps/web/components/admin/ConfirmDialog.tsx`, `Toast.tsx`, `BulkBar.tsx`, `LoginForm.tsx`, `apps/web/components/ui/DataTable.tsx`, `apps/web/app/globals.css`
- Test: 각 부품의 `__tests__` 파일

**Interfaces:**
- Produces:
  - `ConfirmDialog`에 `returnFocus?: () => HTMLElement | null`. 닫힐 때 연 버튼이 DOM에 없으면(`!opener.isConnected`) `returnFocus()`에 초점을 준다. 받은 요소에 `tabIndex`가 없으면 `-1`을 붙인다.
  - `ConfirmDialog`는 `pending`이면 뒷배경 클릭으로 닫히지 않는다(Esc·취소 버튼은 지금처럼 닫힘).
  - `Toast`: 성공 4초, 오류 8초(`TOAST_MS = { success: 4000, error: 8000 }`).
  - `BulkBar`: 라이브 영역(`<p aria-live="polite">`, `sr-only`)을 막대 밖에 늘 렌더하고 막대만 조건부로 띄운다. `count`가 0이면 빈 문자열.
  - `globals.css`: `--shadow-rail` 변수(값은 `color-mix(in srgb, var(--rail) 60%, transparent)` 계열)와 Tailwind 쓰임. `BulkBar`·`Toast` 그림자의 `rgb(16_26_46/…)`를 이 변수로.
  - `DataTable`: `aria-sort`는 `sortKey`와 `onSortChange`가 둘 다 있을 때만 붙인다.
  - `LoginForm`: `maxLength`를 16으로(앞뒤 공백·하이픈이 섞인 붙여넣기 허용). 버튼은 지금처럼 정규화한 8자일 때만 켠다.
- [ ] **Step 1:** 실패 테스트.
  - `ConfirmDialog`: `it('focuses returnFocus when the opener is gone')`(연 버튼을 언마운트한 뒤 닫으면 `returnFocus`가 준 제목에 초점), `it('ignores backdrop clicks while pending')`, `it('wraps Tab from the last button to the first')`.
  - `Toast`: `it('keeps error toasts for 8 seconds')`(7.9초엔 있고 8초 뒤 사라짐).
  - `BulkBar`: `it('announces the first selection from an always-present live region')`(count 0일 때도 `aria-live` 요소가 있고, 1이 되면 "1명 골랐어요").
  - `DataTable`: `it('omits aria-sort when sorting is not wired')`, `it('keeps selections from other pages when toggling the header checkbox')`.
  - `LoginForm`: `it('accepts a pasted code with surrounding spaces')`(`' K7Q2-MX4P '` → 버튼 켜짐, 본문 `{code:'K7Q2MX4P'}`).
- [ ] **Step 2:** 실패 확인.
- [ ] **Step 3:** 구현. 체크박스 대비: `accent-accent`(노랑)가 흰 표면에서 비텍스트 3:1에 못 미치면(06 리뷰 계산 약 1.6:1) 라이트 모드 체크박스에 `--text` 계열 테두리 또는 `accent-[var(--rail)]`처럼 변수 색을 쓴다. 고른 값과 대비 계산을 보고서에 적는다.
- [ ] **Step 4:** `pnpm lint && pnpm typecheck && pnpm test`.
- [ ] **Step 5:** 커밋 `Fix(web) : 관리자 공통 부품 보강`.

### Task 3: 회원 큰 표와 등급 변경 (`/admin/members`)

**Files:**
- Create: `apps/web/types/api/member.ts`, `apps/web/lib/admin-member-api.ts`, `apps/web/hooks/use-admin-members.ts`, `apps/web/components/admin/members/MemberTable.tsx`, `apps/web/components/admin/members/MemberBulkActions.tsx`, `apps/web/app/admin/(console)/members/page.tsx`, `apps/web/lib/run-each.ts`
- Modify: `apps/web/components/admin/nav.ts`
- Test: `apps/web/components/admin/members/__tests__/MemberTable.test.tsx`, `MemberBulkActions.test.tsx`, `apps/web/lib/__tests__/run-each.test.ts`

**Interfaces:**
- Consumes: `GET /members?q&role&period&sort&page&size`(size 최대 100, `role`은 `MEMBER`·`ADMIN`만, `sort`는 `nickname|joinedAt|attendanceRate|penaltyTotal|penaltyRecent` + `,asc|,desc`), `PUT /users/{userId}/role {role}`, `DELETE /members/{userId}`(204, MEMBER만, 아니면 404).
- Produces:
  - `types/api/member.ts`: `MemberPeriod = 'MONTH'|'QUARTER'|'YEAR'|'ALL'`, `MemberResponse { userId; nickname; role; rosterMemberId: number|null; somoimNickname: string|null; joinedAt: string; attendance: { attended; total; rate: number|null }; penalties: { total; recent } }`, `RoleChangeResponse { userId; role }`.
  - `lib/admin-member-api.ts`: `adminMemberApi.list(params: MemberListParams): Promise<PageResponse<MemberResponse>>`, `changeRole(userId: number, role: 'ADMIN'|'MEMBER')`, `revoke(userId: number)`. `MemberListParams { q: string; role: 'MEMBER'|'ADMIN'|null; period: MemberPeriod; sort: SortState; page: number }`(size는 50 고정).
  - `hooks/use-admin-members.ts`: `useAdminMembers(params)`, 쿼리 키 `['admin','members',params]`, `placeholderData: keepPreviousData`. 쓰기는 `['admin','members']`, `['admin','todo']`를 무효화.
  - `lib/run-each.ts`: `runEach<T>(items: T[], fn: (item: T) => Promise<unknown>): Promise<{ done: T[]; failed: { item: T; error: unknown }[] }>` — 차례로(동시에 보내지 않음: 같은 운영진 행 잠금을 두고 서로 기다리지 않게) 실행하고 실패해도 계속한다.
  - `nav.ts`: 묶음 `'동호회원'`에 `{ href: '/admin/members', label: '회원', icon: UsersThreeIcon }`.

- [ ] **Step 1:** 실패 테스트.
  - `run-each.test.ts`: `it('runs one at a time and keeps going after a failure')` — 두 번째가 거부돼도 세 번째가 실행되고 `done` 2개, `failed` 1개, 동시 실행 수 최대 1.
  - `MemberTable.test.tsx`:
    - `it('requests the quarter by default, sorted by nickname, 50 per page')` — 첫 요청 경로 `/members?q=&period=QUARTER&sort=nickname%2Casc&page=0&size=50`(role 없음). 쿼리 문자열은 `URLSearchParams`로 `q`, `role`(있을 때만), `period`, `sort`, `page`, `size` 순서로 만든다. 이 계획의 다른 경로도 같은 방식이다.
    - `it('shows attendance as "68.8% 11/16" and a dash when there is no record')` — `rate: 68.75, attended: 11, total: 16` → `68.8% 11/16`, `total: 0, rate: null` → `—`.
    - `it('marks a recent penalty with the danger badge')` — `penalties { total: 4, recent: 2 }` → `4 / 2`, recent 칸에 `bg-danger` 배지. recent 0이면 배지 없음.
    - `it('shows "명부 없음" when the member has no roster link')`.
    - `it('debounces search by 300ms and resets page and selection')` — 2페이지에서 줄 하나 고른 뒤 "크림" 입력 → 299ms엔 요청 없음, 300ms 뒤 `q=%ED%81%AC%EB%A6%BC&...&page=0`, 고른 줄 0.
    - `it('resets page and selection when period, role or sort changes')`.
    - `it('sorts by attendance when the header is clicked, then flips direction')` — `sort=attendanceRate%2Casc` 다음 `%2Cdesc`(`DataTable`의 지금 동작: 처음 누르면 오름차순).
  - `MemberBulkActions.test.tsx`:
    - `it('offers promotion only when every selected member is a linked MEMBER')` — 명부 없는 MEMBER가 섞이면 "운영진으로 승급" 비활성 + 이유(`title`이 아닌 보이는 보조 문구 "명부에 연결된 동호회원만 승급할 수 있어요").
    - `it('offers demotion only when every selected member is an ADMIN')`, `it('offers revoke only when every selected member is a MEMBER')`.
    - `it('confirms with the names and the result before revoking')` — 설명에 "크림프장인, 슬랩요정" 과 "일반회원이 되고 다가오는 벙 신청도 취소돼요. 참석 기록은 남아요."
    - `it('reports partial failures by name and refetches')` — 3명 강등 중 1명이 409 `USER_ROLE_LAST_ADMIN` → 성공 토스트 "2명을 바꿨어요", 오류 토스트 "슬랩요정: 운영진이 한 명은 있어야 해요.", 목록 다시 요청, 고른 줄 비워짐.
    - `it('returns focus to the table heading after the rows disappear')`.
- [ ] **Step 2:** 실패 확인.
- [ ] **Step 3:** 구현. 열: 고르기, 앱 닉네임(`nickname`), 소모임 닉네임, 등급(`ADMIN`→"운영진", `MEMBER`→"동호회원"), 참석률, 블랙리스트(전체 / 최근 3개월; `rosterMemberId`가 있으면 `/admin/penalties/{rosterMemberId}` 링크), 가입(`formatDate(joinedAt)`). 정렬 가능 열: 앱 닉네임, 참석률, 블랙리스트(전체=`penaltyTotal`), 가입. 위쪽 도구: 검색 입력(`aria-label="닉네임 검색"`), 등급 고르기(전체·동호회원·운영진), 기간 고르기(이번 달·분기·올해·전체 = MONTH·QUARTER·YEAR·ALL, 기본 분기; 라디오 그룹 모양의 버튼 묶음, `aria-pressed`). 제목 `회원 {totalElements}명`(`<h1 tabIndex={-1}>`, `returnFocus` 대상). 빈 상태 "찾는 회원이 없어요 — 앱 닉네임이나 소모임 닉네임으로 찾을 수 있어요." 일괄 막대 버튼: "운영진으로 승급"(`adminButtonClass`), "운영진에서 내리기", "자격 해제"(둘 다 `adminDangerButtonClass`, 확인 대화상자 `tone="danger"`). 강등 확인 설명: "{이름들}을 동호회원으로 바꿔요. 관리자 웹에서 바로 로그아웃돼요." 승급 확인 설명: "{이름들}을 운영진으로 바꿔요. 앱을 다시 열면 운영진 메뉴가 생겨요." 실행은 `runEach`.
- [ ] **Step 4:** `pnpm lint && pnpm typecheck && pnpm test`.
- [ ] **Step 5:** 로컬 API에 붙여 쿠키로 열어 보기(Global Constraints). 승급 → 표에서 등급 바뀜, 본인 강등 → `USER_ROLE_SELF` 메시지.
- [ ] **Step 6:** 커밋 `Feat(web) : 관리자 회원 표와 등급 변경 추가`.

### Task 4: 운영진과 등급 변경 기록 (`/admin/admins`)

**Files:**
- Create: `apps/web/types/api/role-change.ts`, `apps/web/components/admin/admins/AdminsPage.tsx`, `apps/web/app/admin/(console)/admins/page.tsx`
- Modify: `apps/web/lib/admin-member-api.ts`(`roleChanges(page)`), `apps/web/hooks/use-admin-members.ts`, `apps/web/components/admin/nav.ts`
- Test: `apps/web/components/admin/admins/__tests__/AdminsPage.test.tsx`

**Interfaces:**
- Consumes: `GET /members?role=ADMIN&sort=nickname,asc&page=0&size=100`(활성 운영진 전부; 100명을 넘지 않는다고 본다), `GET /role-changes?page&size`, Task 3의 `adminMemberApi.changeRole`, `useAdminMe()`(내 id).
- Produces: `RoleChangeLogResponse { id; actorId; actorNickname: string|null; targetId; targetNickname: string|null; fromRole: Role; toRole: Role; createdAt: string }`. `nav.ts` 묶음 `'운영'`(08이 벙·공지 등을 더함)에 `{ href: '/admin/admins', label: '운영진', icon: ShieldStarIcon }`.

- [ ] **Step 1:** 실패 테스트.
  - `it('lists active admins and hides the demote button on my own row')`.
  - `it('demotes after confirming and refetches both lists')` — 확인 설명 "{이름}을 동호회원으로 바꿔요. 관리자 웹에서 바로 로그아웃돼요.", 요청 `PUT /users/7/role {"role":"MEMBER"}`, 이후 운영진 목록·기록 다시 요청.
  - `it('shows the last-admin refusal message')` — 409 `USER_ROLE_LAST_ADMIN` → 토스트 "운영진이 한 명은 있어야 해요."
  - `it('shows role changes newest first with a placeholder for withdrawn users')` — `targetNickname: null` → "탈퇴한 회원", 줄 문구 "{누가}님이 {누구}님을 {동호회원→운영진}", 시각 `formatDateTime`.
  - `it('pages the role change log by 20')` — 두 번째 페이지 요청 `/role-changes?page=1&size=20`.
- [ ] **Step 2:** 실패 확인.
- [ ] **Step 3:** 구현. 두 구역(운영진 목록 표, 등급 변경 기록 표 + `Pagination`). 승급은 여기서 하지 않고 안내 문구 "운영진 지정은 회원 표에서 동호회원을 골라서 해요."와 `/admin/members?role=MEMBER` 링크(회원 화면이 쿼리 `role`을 첫 값으로 읽게 Task 3 훅에 `initialRole` 허용; 그 외 URL 상태는 두지 않는다).
- [ ] **Step 4:** `pnpm lint && pnpm typecheck && pnpm test`.
- [ ] **Step 5:** 로컬 API에 붙여 쿠키로 열어 보기.
- [ ] **Step 6:** 커밋 `Feat(web) : 관리자 운영진 화면 추가`.

### Task 5: 승인 대기 (`/admin/requests`)와 레일 배지

**Files:**
- Create: `apps/web/types/api/membership.ts`, `apps/web/types/api/roster.ts`, `apps/web/lib/admin-membership-api.ts`, `apps/web/hooks/use-admin-requests.ts`, `apps/web/components/admin/requests/RequestTable.tsx`, `RosterChoice.tsx`, `RejectDialog.tsx`, `apps/web/app/admin/(console)/requests/page.tsx`, `apps/web/lib/default-choice.ts`
- Modify: `apps/web/components/admin/nav.ts`, `apps/web/components/admin/Rail.tsx`
- Test: `apps/web/components/admin/requests/__tests__/RequestTable.test.tsx`, `apps/web/lib/__tests__/default-choice.test.ts`, `apps/web/components/admin/__tests__/Rail.test.tsx`(또는 기존 AdminShell 테스트)

**Interfaces:**
- Consumes: `GET /membership-requests?status=PENDING&page&size`, `POST /membership-requests/{id}/approve { rosterMemberId } | { createNew: true }`, `POST /membership-requests/{id}/reject { reason }`(1~200자), `POST /membership-requests/bulk-approve` → `{ approvedCount, skippedCount }`, `GET /roster-members?q&linked=false&page=0&size=20`(다른 명부 찾기).
- Produces:
  - 타입은 앱 `apps/mobile/types/api/membership.ts`·`roster.ts`를 그대로 복사(`MembershipReviewItemResponse`, `MembershipApproveRequest`, `BulkApproveResponse`, `RosterCandidateResponse`, `RosterMemberResponse`).
  - `lib/default-choice.ts`: `type Choice = RosterCandidateResponse | 'NEW' | null`, `defaultChoice(request): Choice` — 앱 `components/membership/RequestCard.tsx`와 같은 규칙(후보 0 → `'NEW'`, 후보 1이고 `bulkApprovable` → 그 후보, 그 밖 → `null`).
  - 쿼리 키 `['admin','requests',page]`. 쓰기는 `['admin','requests']`, `['admin','todo']`, `['admin','members']`를 무효화. 레일 배지는 06의 `['admin','todo','pending']` 쿼리(`use-admin-todo`)를 같이 읽는다.
  - `nav.ts` 묶음 `'동호회원'`에 `{ href: '/admin/requests', label: '승인 대기', icon: UserCheckIcon, badge: 'requests' }`(회원 다음).

- [ ] **Step 1:** 실패 테스트.
  - `default-choice.test.ts`: 후보 0 → `'NEW'`, 후보 1 + `bulkApprovable: true` → 그 후보, 후보 1 + `bulkApprovable: false` → `null`, 후보 2 → `null`.
  - `RequestTable.test.tsx`:
    - `it('preselects the default choice and approves with it')` — 후보 1개(`bulkApprovable`) → 그 라디오가 골라져 있고 "승인" 누르면 `{"rosterMemberId":12}`.
    - `it('requires a choice when candidates conflict')` — 후보 2개 → 승인 버튼 비활성, 하나 고르면 켜짐.
    - `it('approves as a new roster entry')` — "새 명부 항목" 고르면 `{"createNew":true}`.
    - `it('finds another roster entry and approves with it')` — "다른 명부 찾기"에 "슬랩" 입력 300ms 뒤 `/roster-members?q=%EC%8A%AC%EB%9E%A9&linked=false&page=0&size=20`, 결과를 고르면 승인 본문에 그 id.
    - `it('requires a reason to reject and sends it trimmed')` — 빈 사유면 확정 비활성, 201자 입력 불가(`maxLength` 200), `'  사진이 달라요 '` → `{"reason":"사진이 달라요"}`. 설명 "신청한 사람에게 사유가 보여요."
    - `it('drops the row after another admin already handled it')` — 409 `MEMBERSHIP_REQUEST_ALREADY_REVIEWED` → 오류 토스트 "이미 처리된 신청입니다.", 목록 다시 요청, 초점은 제목.
    - `it('bulk approves after confirming and reports both counts')` — 확인 설명 "명부 후보가 하나로 정해진 신청을 모두 승인해요. 나머지는 그대로 남아요." → 토스트 "3건을 승인했어요. 2건은 그대로 남았어요."(`skippedCount` 0이면 앞 문장만).
    - `it('warns that a timed-out bulk approval may still be running')` — `CLIENT_TIMEOUT` → "처리 중일 수 있어요. 잠시 뒤 목록을 새로고침해 주세요.", `CLIENT_NETWORK` → "처리됐는지 확인하지 못했어요. 연결을 확인하고 목록을 새로고침해 주세요."
    - `it('shows the empty state')` — "기다리는 신청이 없어요 — 동호회원 인증을 신청하면 여기에 보여요."
  - Rail: `it('shows the pending count as a hold badge on 승인 대기')` — 건수 3 → 배지 "3"(`aria-label="승인 대기 3건"`), 0이면 배지 없음.
- [ ] **Step 2:** 실패 확인.
- [ ] **Step 3:** 구현. 한 줄 = 신청 하나: 앱 닉네임, 소모임 닉네임, 신청 시각, 명부 고르기(라디오 그룹 `aria-label="{이름} 연결할 명부"`: 후보들 + "새 명부 항목" + "다른 명부 찾기" 펼침), 승인·거절 버튼. 고르기 상태는 신청 id별로 페이지 안에 둔다. 일괄 승인은 표 위 버튼(건수 0이면 숨김). 이 화면은 `BulkBar`를 쓰지 않는다(일괄 승인이 고르기와 무관한 서버 규칙이라서).
- [ ] **Step 4:** `pnpm lint && pnpm typecheck && pnpm test`.
- [ ] **Step 5:** 로컬 API에 붙여 쿠키로 열어 보기. 처리할 일 화면의 승인 대기 카드 링크가 이 화면으로 열리는지.
- [ ] **Step 6:** 커밋 `Feat(web) : 관리자 승인 대기 화면 추가`.

### Task 6: 명부 검색·메모·CSV 업로드 (`/admin/roster`)

**Files:**
- Create: `apps/web/lib/admin-roster-api.ts`, `apps/web/hooks/use-admin-roster.ts`, `apps/web/components/admin/roster/RosterTable.tsx`, `NoteEditor.tsx`, `CsvImport.tsx`, `apps/web/app/admin/(console)/roster/page.tsx`
- Modify: `apps/web/types/api/roster.ts`(`RosterImportResponse` 추가), `apps/web/components/admin/nav.ts`
- Test: `apps/web/components/admin/roster/__tests__/RosterTable.test.tsx`, `CsvImport.test.tsx`

**Interfaces:**
- Consumes: `GET /roster-members?q&linked&page&size`(`linked`: 없으면 전체, `true`·`false`), `PATCH /roster-members/{id} { note }`(0~200자, 빈 값은 `null`로 보냄), `POST /roster-members/import`(multipart 필드 이름 `file`) → `RosterImportResponse { addedCount; skipped: { line; somoimNickname; reason }[]; errors: { line; reason }[] }`.
- Produces: `adminRosterApi.search({ q, linked, page })`, `updateNote(id, note: string|null)`, `importCsv(file: File)`. 쿼리 키 `['admin','roster',params]`. 쓰기는 `['admin','roster']`, `['admin','requests']`를 무효화. `nav.ts` 묶음 `'동호회원'`에 `{ href: '/admin/roster', label: '명부', icon: AddressBookIcon }`.

- [ ] **Step 1:** 실패 테스트.
  - `RosterTable.test.tsx`:
    - `it('searches with debounce and filters by link state')` — 기본 `/roster-members?q=&page=0&size=50`, "안 됨" → `&linked=false`.
    - `it('shows source and link state in words')` — `source: 'IMPORT'` → "CSV", `'APP'` → "앱", `userId` 있음 → "연결됨", 없음 → "안 됨".
    - `it('edits a note inline and clears it to null')` — "메모 수정" → 입력(`maxLength` 200) → 저장 시 `PATCH /roster-members/5 {"note":"총무"}`, 공백만 → `{"note":null}`, Esc는 취소. 저장 뒤 성공 토스트 "메모를 저장했어요."
    - `it('links to the penalty history')` — 줄의 "블랙리스트" 링크 `/admin/penalties/5`.
  - `CsvImport.test.tsx`:
    - `it('uploads the file as multipart and shows the result')` — `FormData`의 `file`이 고른 파일, 결과 "12명을 추가했어요", 건너뛴 표(줄·소모임 닉네임·이유)와 오류 표(줄·이유).
    - `it('says when there is nothing skipped or wrong')` — 빈 목록 → "건너뛴 줄이 없어요", "오류가 없어요".
    - `it('blocks files over 1MB before sending')` — 1MB+1 바이트 → 요청 없음, 오류 문구 "1MB 이하 파일만 올릴 수 있어요."
    - `it('accepts only .csv files')` — `input accept=".csv,text/csv"`, 이름이 `.csv`가 아니면 요청 없이 "CSV 파일을 골라 주세요."
    - `it('shows the API message for a bad CSV')` — 400 `ROSTER_CSV_ENCODING` → "CSV 파일을 UTF-8로 저장해 다시 올려 주세요."
    - `it('tells the user an import may have finished after a timeout')` — `CLIENT_TIMEOUT` → "올라갔는지 확인하지 못했어요. 명부를 검색해 본 뒤 다시 올려 주세요."(다시 올려도 이미 있는 닉네임은 건너뛰므로 안전하다는 점을 보조 문구로).
- [ ] **Step 2:** 실패 확인.
- [ ] **Step 3:** 구현. 화면 위에 CSV 업로드 구역(설명: "첫 줄에 '소모임닉네임' 머리글이 있는 UTF-8 CSV, 5,000행까지. 이미 있는 닉네임은 건너뛰어요."), 아래에 명부 표. 업로드 중에는 버튼 로딩, 결과는 다음 업로드나 화면 이탈까지 남긴다.
- [ ] **Step 4:** `pnpm lint && pnpm typecheck && pnpm test`.
- [ ] **Step 5:** 로컬 API에 붙여 쿠키로 열어 보기(작은 CSV 하나 업로드, 중복 줄 건너뜀 확인).
- [ ] **Step 6:** 커밋 `Feat(web) : 관리자 명부 화면 추가`.

### Task 7: 블랙리스트 (`/admin/penalties`, `/admin/penalties/[rosterId]`)

**Files:**
- Create: `apps/web/types/api/penalty.ts`, `apps/web/lib/admin-penalty-api.ts`, `apps/web/hooks/use-admin-penalties.ts`, `apps/web/components/admin/penalties/PenaltyList.tsx`, `PenaltyDetail.tsx`, `apps/web/app/admin/(console)/penalties/page.tsx`, `apps/web/app/admin/(console)/penalties/[rosterId]/page.tsx`
- Modify: `apps/web/components/admin/nav.ts`
- Test: `apps/web/components/admin/penalties/__tests__/PenaltyList.test.tsx`, `PenaltyDetail.test.tsx`

**Interfaces:**
- Consumes: `GET /penalties?page&size`(활성 기록이 있는 명부별 요약), `GET /roster-members/{id}/penalties`, `POST /penalties/{id}/revoke { reason }`(1~200자). `parseId`(`lib/parse-id.ts`).
- Produces: 타입은 앱 `apps/mobile/types/api/penalty.ts` 복사. 쿼리 키 `['admin','penalties',...]`. 취소는 `['admin','penalties']`, `['admin','members']`를 무효화. `nav.ts` 묶음 `'동호회원'`에 `{ href: '/admin/penalties', label: '블랙리스트', icon: WarningOctagonIcon }`(`isCurrent`가 상세 경로도 지금 위치로 본다).

- [ ] **Step 1:** 실패 테스트.
  - `PenaltyList.test.tsx`: `it('lists people with active records and links to the detail')`(소모임 닉네임, 전체, 최근 3개월 — 최근 ≥1이면 danger 배지, 줄 링크 `/admin/penalties/{rosterMemberId}`), `it('shows the empty state')`("기록이 있는 사람이 없어요 — 늦은 취소를 기록하거나 노쇼로 바꾸면 여기에 보여요."), `it('pages by 50')`.
  - `PenaltyDetail.test.tsx`:
    - `it('shows each record with meetup, kind and state')` — 종류 `LATE_CANCEL` → "늦은 취소", `NO_SHOW` → "노쇼", 취소된 기록은 "취소됨 · {사유}"로 흐리게, 벙 날짜 `formatDate(meetupStartsAt)`.
    - `it('revokes with a required reason')` — 확인 설명 "취소한 기록은 횟수에서 빠지고, 본인에게 사유가 보여요.", 빈 사유면 확정 비활성, `{"reason":"현장 확인"}`, 이후 다시 요청, 초점은 제목.
    - `it('shows the already-revoked message')` — 409 `PENALTY_ALREADY_REVOKED` → 토스트 "이미 취소된 블랙리스트 기록입니다."
    - `it('shows not found for an invalid or unknown roster id')` — `rosterId='abc'`는 요청 없이, 404는 응답 뒤 "명부에서 찾을 수 없어요 — 주소가 잘못됐거나 명부에 없는 사람이에요."와 `/admin/penalties` 링크.
- [ ] **Step 2:** 실패 확인.
- [ ] **Step 3:** 구현. 사유 입력이 있는 확인은 Task 5의 `RejectDialog`를 일반화한 `ReasonDialog`(`components/admin/ReasonDialog.tsx`: `ConfirmDialog` props + `reasonLabel`, `onConfirm(reason: string)`, 1~200자, 앞뒤 공백 제거)로 바꿔 두 화면이 같이 쓴다. Task 5 테스트가 계속 통과해야 한다.
- [ ] **Step 4:** `pnpm lint && pnpm typecheck && pnpm test`.
- [ ] **Step 5:** 로컬 API에 붙여 쿠키로 열어 보기.
- [ ] **Step 6:** 커밋 `Feat(web) : 관리자 블랙리스트 화면 추가`.

### Task 8: 브라우저 확인과 문서

**Files:**
- Modify: `docs/superpowers/specs/2026-12-02-phase3-admin-web-design.md`(7-5 표), `.claude/rules/web.md`, 확인 중 고칠 것이 생기면 해당 파일과 테스트
- Test: 고친 것에 대한 테스트

- [ ] **Step 1:** 로컬에서 띄운다. API `cd apps/api && ./gradlew bootRun`(local 프로필). 8080을 다른 프로그램이 쓰고 있으면 끄지 말고 `--args='--server.port=18080'`로 띄우고, 웹은 `API_ORIGIN=http://localhost:18080 pnpm dev`(포트 3000 — local 허용 Origin). 로컬 DB에 ADMIN이 없으면 한 명을 지정하고 방법을 보고서에 적는다. 코드: `POST http://localhost:<API 포트>/api/v1/dev/web-login-codes?userId=<ADMIN id>`.
- [ ] **Step 2:** Playwright로 확인하고 스크린샷을 남긴다.
  - 회원 표: 기간·등급·정렬·검색, 한 명 승급 → 운영진 화면에 보임 → 강등 → 다시 동호회원. 본인 강등 거절 메시지.
  - 승인 대기: 로컬 DB에 신청이 없으면 앱 없이 만들 수 있는 방법(기존 테스트 픽스처·SQL)을 보고서에 적고 하나 만들어 승인·거절, 레일 배지 숫자 변화.
  - 명부: CSV 업로드(새 줄·중복 줄), 메모 수정.
  - 블랙리스트: 기록이 있으면 하나 취소.
  - 키보드만으로: 회원 고르기 → 일괄 막대 → 확인 대화상자 → 처리 뒤 초점이 제목에 감.
  - 폭 1280·900·700px, 라이트·다크, `prefers-reduced-motion: reduce`.
  - 각 화면의 요청이 모두 쿠키로 200인지(네트워크 탭에 401 없음).
- [ ] **Step 3:** 설계 7-5 표 아래에 "관리자 웹이 읽는 기존 API에 `@AdminWebApi`를 붙인 것" 줄을 더하고 `GET /api/v1/meetups`를 적는다(06에서 붙임). 07에서 더 붙인 것이 있으면 같이 적는다.
- [ ] **Step 4:** `.claude/rules/web.md`: 사유를 받는 확인은 `ReasonDialog`, 여러 명 쓰기는 `runEach`(차례로, 실패해도 계속, 이름별 결과), 표를 바꾸는 조건이 바뀌면 페이지 0·고른 줄 비우기, 줄이 사라지는 쓰기는 `returnFocus`로 제목에 초점 — 각 한 줄.
- [ ] **Step 5:** 고친 것이 있으면 테스트를 더하고 `pnpm lint && pnpm typecheck && pnpm test`. 띄운 서버는 모두 끄고 포트가 비었는지 확인한다.
- [ ] **Step 6:** 커밋. 코드 수정은 `Fix(web) : <무엇>`, 문서는 `Docs : 관리자 웹 회원 화면 규칙 추가`.
