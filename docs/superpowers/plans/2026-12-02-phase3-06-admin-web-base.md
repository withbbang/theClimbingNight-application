# 관리자 웹 기반 + 앱 웹 로그인 화면 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 운영진이 앱에서 받은 코드로 PC 웹(`/admin`)에 로그인해 "처리할 일" 첫 화면을 보고, 07·08이 그 위에 화면을 얹을 공통 틀(레일·표·일괄 막대·확인 대화상자·토스트·관리자 API 호출)을 갖춘다.

**Architecture:** `apps/web`의 `app/admin/` 아래에 로그인 화면(`login/`)과 가드가 걸린 라우트 그룹(`(console)/`)을 둔다. 세션 쿠키는 `Path=/api`라 Next 서버는 세션을 모르므로, 로그인 확인·데이터 조회는 모두 클라이언트에서 `adminFetch`(`X-Admin-Web: 1`)로 한다. 앱(`apps/mobile`)에는 운영진 메뉴에 코드를 보여 주는 화면 하나를 더한다.

**Tech Stack:** Next.js 16.4.6 App Router, React 19.3, TypeScript, Tailwind 4, TanStack Query 5, `motion`(새로 설치), Vitest + Testing Library / Expo Router + jest-expo.

**Spec:** `docs/superpowers/specs/2026-12-02-phase3-admin-web-design.md` (2·5·9·10·13·14장). API는 계획 05로 `dev`에 들어가 있다.

## Global Constraints

- 패키지 매니저 pnpm만. `motion`은 `cd apps/web && pnpm add motion`으로 넣고, 쓸 API는 설치된 `node_modules/motion`의 타입으로 확인한다(`motion/react`에서 import).
- 관리자 API 호출은 모두 `lib/api.ts`의 `adminFetch`로 하고 `X-Admin-Web: 1` 헤더를 붙인다. 공개 페이지의 `apiFetch`는 동작을 바꾸지 않는다.
- 웹 로그인: `POST /api/v1/web-sessions` `{ code }` → 201, 응답 `UserResponse { id, nickname, role }`. 로그아웃 `DELETE /api/v1/web-sessions/current`, 모든 기기 `DELETE /api/v1/web-sessions` (둘 다 204).
- 로그인 확인: `GET /api/v1/users/me`. 401 `AUTH_REQUIRED` → `/admin/login?next=<지금 경로>`. 403 `AUTH_FORBIDDEN` 또는 role이 ADMIN이 아님 → 막는 화면.
- 코드 입력: 앱이 보여 주는 형식은 `K7Q2-MX4P`(4자-4자). 글자 집합 `23456789ABCDEFGHJKMNPQRSTUVWXYZ`, 8자, 60초. 웹은 소문자를 대문자로 바꾸고 `-`·공백을 받아 준다(API도 같은 정규화를 한다).
- 에러 문구는 API `message`를 그대로 보여 준다(`AUTH_WEB_CODE_INVALID` "코드가 맞지 않거나 시간이 지났어요. 앱에서 새 코드를 받아 주세요.", `AUTH_WEB_CODE_RATE_LIMITED` "코드를 너무 여러 번 입력했어요. 1분 뒤 다시 해 주세요.", `AUTH_CSRF_REJECTED` "요청을 확인하지 못했어요. 페이지를 새로 고친 뒤 다시 해 주세요.").
- 색: `app/globals.css` 변수만. 레일 `#101A2E`(두 모드 모두), 본문은 기존 `--background`(라이트 초크 `#EEF2F8`, 다크 `#101A2E`). `--danger`를 추가하는데 값은 `apps/mobile/lib/theme.ts`와 같게 라이트 `#B3261E`, 다크 `#FF9B91`. 글꼴 Pretendard. 숫자 열은 `tabular-nums`.
- 기억에 남는 한 가지: 홀드 모양(`.hold`, `border-radius: 50% 32% 55% 42%`). 레일의 지금 위치 표시와 건수 배지에만 쓴다.
- 폭: 1024px 이상 레일 전체, 768~1023px 레일 아이콘만, 768px 미만은 "PC나 태블릿에서 열어 주세요. 휴대폰에서는 앱 운영진 메뉴를 쓰세요." 안내만.
- 움직임: `motion`으로 `transform`·`opacity`만. 앱 루트에 `MotionConfig reducedMotion="user"`를 둬 `prefers-reduced-motion`이면 끝 상태로. 레일 위치 표시 미끄러짐(`layoutId`), 표 줄 차례로 등장, 일괄 막대 아래에서 올라옴, 대화상자·토스트 등장, 숫자 배지 바뀜.
- 접근성: 표는 `<table>`, 고르기는 `<input type="checkbox">`, 정렬 머리글은 `<button>` + `aria-sort`, 대화상자는 `role="dialog"` `aria-modal="true"` 열면 취소 버튼에 초점·Esc로 닫힘·닫으면 연 버튼으로 초점 복귀. 초점 보임, 대비 WCAG AA.
- 화면 작업은 `frontend-design` 스킬을 읽고 따른다(사용자 선호: 디자인 스킬 사용, 애니메이션 많이). 레이아웃은 설계 9-3 그림(A 밤벽 레일)이 정답이다. 별도 디자인 계획 문서는 두지 않는다(레이아웃 시안은 설계 단계에서 확정됨).
- `/admin/:path*` 응답 헤더 `X-Robots-Tag: noindex`, `Cache-Control: no-store`. 기존 `frame-ancestors 'none'` 유지. 관리자 레이아웃 metadata `robots: { index: false }`.
- 앱: `AdminScreen`·`useAdminMutation` 규칙, 색은 `useTheme`, 날짜·시각은 `lib/kst.ts`, 네이티브 변경 없음(EAS Update 가능).
- 07·08이 만들 화면(`/admin/members` 등)으로 가는 링크는 지금 404여도 된다. 06이 끝나도 `master`에 푸시하지 않는다(08까지 끝난 뒤 배포).

## Review Focus

1. 로그인 뒤 `next`로 다른 사이트(`//evil.com`, `https://evil.com`, `/\evil`)나 `/admin` 밖으로 보내지 않는다 → Task 3 테스트.
2. 세션이 화면을 보는 도중 만료되면(어떤 조회든 401) 한 번만 로그인 화면으로 보내고, 로그인 화면에서 다시 401 루프를 돌지 않는다 → Task 4 테스트.
3. 로그아웃 요청이 401(세션이 이미 없음)이어도 로그아웃된 것으로 보고 로그인 화면으로 간다(캐시도 비움) → Task 4 테스트.
4. 204 응답(로그아웃)과 빈 본문을 오류로 보지 않는다 → Task 1 테스트.
5. 앱 코드 화면에서 60초가 지나면 코드를 지우고 "새 코드 받기"만 보이며, 눌러야만 새 코드를 받는다(자동 반복 요청 없음) → Task 7 테스트.

---

### Task 1: 관리자 API 호출 (`adminFetch`)과 시험 도구

**Files:**
- Modify: `apps/web/lib/api.ts`
- Modify: `apps/web/test-utils/server.tsx`
- Create: `apps/web/types/api/user.ts`
- Test: `apps/web/lib/__tests__/api.test.ts`

**Interfaces:**
- Produces:
  - `adminFetch<T>(path: string, options?: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; form?: FormData }): Promise<T>` — `/api/v1${path}`, 헤더 `Accept: application/json`, `X-Admin-Web: 1`, `body`가 있으면 JSON(`Content-Type: application/json`), `form`이면 FormData 그대로(Content-Type 안 붙임). 204는 `undefined`. 시간 초과·네트워크·응답 해석은 `apiFetch`와 같은 `ApiError`.
  - `isAuthRequired(error: unknown): boolean` (401 + `AUTH_REQUIRED`), `isForbidden(error: unknown): boolean` (403 + `AUTH_FORBIDDEN`) — `lib/api-error.ts`.
  - `types/api/user.ts`: `type Role = 'USER' | 'MEMBER' | 'ADMIN'`, `interface UserResponse { id: number; nickname: string; role: Role }`.
  - `mockServer` 확장: 키가 `'POST /web-sessions'`처럼 메서드로 시작하면 그 메서드만, 경로만이면 GET. 돌려주는 `calls`는 `{ method, path, headers, body }[]`. 기존 테스트가 쓰는 `calls`(문자열 배열)는 그대로 통과하도록 `paths` 별도 필드를 두거나 기존 사용처를 고친다(기존 테스트가 모두 통과해야 함).

- [ ] **Step 1: 실패 테스트 작성** (`api.test.ts`에 추가)
  - `adminFetch sends X-Admin-Web and JSON body`: `POST /web-sessions`에 `{ code: 'K7Q2MX4P' }` → fetch 호출의 헤더 `X-Admin-Web: '1'`, `Content-Type: 'application/json'`, 본문 JSON 일치.
  - `adminFetch returns undefined for 204`: `DELETE /web-sessions/current` 204 빈 본문 → `undefined`, 오류 없음.
  - `adminFetch sends FormData without Content-Type`.
  - `adminFetch throws ApiError with server message` (401 `AUTH_REQUIRED`) 그리고 `isAuthRequired`가 true.
  - `apiFetch does not send X-Admin-Web`.
- [ ] **Step 2:** `cd apps/web && pnpm test lib/__tests__/api.test.ts` → 새 테스트 FAIL(`adminFetch` 없음).
- [ ] **Step 3: 구현.** `apiFetch`와 공통 부분은 내부 `request` 함수로 모으고 `apiFetch`의 동작(헤더·경로)은 바꾸지 않는다.
- [ ] **Step 4:** `pnpm test && pnpm lint && pnpm typecheck` → 모두 PASS.
- [ ] **Step 5: 커밋** `Feat(web) : 관리자 API 호출 추가`

### Task 2: 디자인 토큰과 공통 부품 (DataTable·일괄 막대·확인 대화상자·토스트)

**Files:**
- Modify: `apps/web/package.json` (`motion`), `apps/web/app/globals.css`, `apps/web/app/providers.tsx`
- Create: `apps/web/components/ui/DataTable.tsx`, `apps/web/components/ui/Pagination.tsx`, `apps/web/components/admin/BulkBar.tsx`, `apps/web/components/admin/ConfirmDialog.tsx`, `apps/web/components/admin/Toast.tsx`, `apps/web/components/admin/styles.ts`
- Test: `apps/web/components/ui/__tests__/DataTable.test.tsx`, `apps/web/components/admin/__tests__/ConfirmDialog.test.tsx`, `apps/web/components/admin/__tests__/BulkBar.test.tsx`, `apps/web/components/admin/__tests__/Toast.test.tsx`

**Interfaces:**
- Produces:
  - CSS 변수 `--danger`(라이트 `#b3261e`, 다크 `#ff9b91`)와 `--rail`(`#101a2e`), `--rail-text`(`#eef2f8`), `--rail-muted`(`#aab7cf`); `@theme`에 `--color-danger`, `--color-rail`, `--color-rail-text`, `--color-rail-muted`.
  - `providers.tsx`에 `MotionConfig reducedMotion="user"`와 `ToastProvider`.
  - `DataTable<T>` props:
    ```ts
    interface Column<T> { key: string; header: string; cell: (row: T) => ReactNode; sortKey?: string; numeric?: boolean }
    type SortState = { key: string; dir: 'asc' | 'desc' };
    interface DataTableProps<T> {
      caption: string;               // 화면에서는 숨기고 스크린리더용
      columns: Column<T>[];
      rows: T[] | undefined;         // undefined면 로딩 줄 5개
      rowKey: (row: T) => number;
      sort?: SortState; onSortChange?: (sort: SortState) => void;
      selected?: ReadonlySet<number>; onSelectedChange?: (next: Set<number>) => void; // 주면 고르기 열이 생김
      empty: ReactNode;
    }
    ```
    정렬 머리글을 누르면 같은 열이면 asc↔desc, 다른 열이면 asc. 머리글 체크박스는 지금 보이는 줄 전체를 고르거나 풀고, 일부만 골랐으면 `indeterminate`.
  - `Pagination({ page, totalPages, onChange })` — 0부터 세는 page, "이전/다음"과 `n / N`.
  - `BulkBar({ count, children })` — count가 0이면 렌더하지 않고, 1 이상이면 "{count}명 골랐어요"와 작업 버튼(children)을 아래에서 올라오게 보여 준다. 문구의 단위는 `unit` prop(기본 `명`).
  - `ConfirmDialog({ open, title, description, confirmLabel, tone?: 'danger', pending?, onConfirm, onCancel })`.
  - `useToast(): { show(message: string, tone?: 'success' | 'error'): void }` — 4초 뒤 사라짐, 여러 개 쌓임, `role="status"`(error는 `role="alert"`).
  - `components/admin/styles.ts`: `adminButtonClass`, `adminDangerButtonClass`, `adminGhostButtonClass` (레일·본문에서 같이 쓸 버튼 모양).

- [ ] **Step 1: 실패 테스트 작성**
  - DataTable: `sorts by clicking a header` (onSortChange `{key:'nickname',dir:'asc'}` → 다시 누르면 `desc`, `aria-sort` 값), `selects all visible rows from the header checkbox`, `marks the header checkbox indeterminate when some rows are selected`, `shows loading rows when rows are undefined`, `shows the empty state`, `numeric columns use tabular-nums`.
  - ConfirmDialog: `focuses cancel when opened`, `closes on Escape`, `calls onConfirm`, `disables confirm while pending`, `returns focus to the opener after closing`.
  - BulkBar: `renders nothing when count is 0`, `shows the count`.
  - Toast: `shows a message and removes it after 4 seconds` (fake timers), `error toasts use role alert`.
- [ ] **Step 2:** `pnpm test components` → FAIL.
- [ ] **Step 3: 구현.** `pnpm add motion` 후 설치된 버전 타입으로 `motion`, `AnimatePresence`, `MotionConfig`를 쓴다. jsdom에서 애니메이션이 테스트를 막으면 테스트 쪽에서 `MotionConfig reducedMotion="always"`로 감싸는 렌더 도우미를 `test-utils`에 둔다.
- [ ] **Step 4:** `pnpm test && pnpm lint && pnpm typecheck` → PASS.
- [ ] **Step 5: 커밋** `Feat(web) : 관리자 공통 부품 추가`

### Task 3: 로그인 화면 (`/admin/login`)

**Files:**
- Create: `apps/web/app/admin/login/page.tsx`, `apps/web/components/admin/LoginForm.tsx`, `apps/web/lib/admin-auth-api.ts`, `apps/web/lib/safe-next.ts`
- Test: `apps/web/components/admin/__tests__/LoginForm.test.tsx`, `apps/web/lib/__tests__/safe-next.test.ts`

**Interfaces:**
- Consumes: `adminFetch`, `UserResponse`.
- Produces:
  - `adminAuthApi = { login(code: string): Promise<UserResponse>; logout(): Promise<void>; logoutAll(): Promise<void>; me(): Promise<UserResponse> }` (`POST /web-sessions`, `DELETE /web-sessions/current`, `DELETE /web-sessions`, `GET /users/me`).
  - `normalizeCode(input: string): string` — 공백·`-` 제거, 대문자.
  - `safeNext(next: string | null): string` — `/admin`으로 시작하고 `/admin/login`이 아니며 `//`·`/\`·스킴이 없는 경로만 그대로, 아니면 `/admin`.

- [ ] **Step 1: 실패 테스트 작성**
  - safe-next: `keeps /admin/members?page=2`, 그리고 `/`, `//evil.com`, `/\\evil.com`, `https://evil.com`, `/admin/login`, `/app/notices`, `null` → 모두 `/admin`.
  - LoginForm:
    - `sends the normalized code and goes to next` — `k7q2-mx4p ` 입력 → `POST /web-sessions` 본문 `{ code: 'K7Q2MX4P' }`, 성공 후 `router.replace('/admin/members')`(next가 `/admin/members`일 때). `next/navigation`의 `useRouter`·`useSearchParams`는 vi.mock.
    - `shows the server message on a wrong code` — 400 `AUTH_WEB_CODE_INVALID` 메시지가 그대로 보이고 입력값은 남음.
    - `shows the rate limit message` — 429.
    - `disables the button until 8 characters are entered` (정규화 뒤 8자).
    - `explains where to get a code` — "앱 › 내 정보 › 운영진 메뉴 › 웹 로그인" 안내 문구가 보임.
- [ ] **Step 2:** `pnpm test components/admin lib` → FAIL.
- [ ] **Step 3: 구현.** 화면은 가운데 카드 하나(로고 홀드 + "운영진 로그인" + 코드 입력 1칸 + 버튼). 입력은 `autoComplete="one-time-code"`, `inputMode="text"`, `autoCapitalize="characters"`, 최대 9자. 성공하면 React Query 캐시에 `['admin','me']`로 응답을 넣고 이동. `useSearchParams`를 쓰므로 페이지에서 `Suspense`로 감싼다.
- [ ] **Step 4:** `pnpm test && pnpm lint && pnpm typecheck` → PASS.
- [ ] **Step 5: 커밋** `Feat(web) : 관리자 웹 로그인 화면 추가`

### Task 4: 관리자 틀 — 가드·레일·로그아웃·401 처리

**Files:**
- Create: `apps/web/app/admin/(console)/layout.tsx`, `apps/web/components/admin/AdminShell.tsx`, `apps/web/components/admin/Rail.tsx`, `apps/web/components/admin/nav.ts`, `apps/web/components/admin/SmallScreenNotice.tsx`, `apps/web/hooks/use-admin-me.ts`, `apps/web/hooks/use-admin-mutation.ts`
- Modify: `apps/web/next.config.ts`
- Test: `apps/web/components/admin/__tests__/AdminShell.test.tsx`, `apps/web/hooks/__tests__/use-admin-mutation.test.tsx`, `apps/web/__tests__/next-config.test.ts`

**Interfaces:**
- Consumes: `adminAuthApi`, `isAuthRequired`, `isForbidden`, `useToast`, `ConfirmDialog`.
- Produces:
  - `useAdminMe()` — `useQuery({ queryKey: ['admin','me'], queryFn: adminAuthApi.me })`.
  - `useAdminMutation<TData, TVariables>(fn, invalidate: QueryKey[], opts?: { success?: string; onSuccess?: (data, vars) => void })` — 성공하면 `success` 문구 토스트, 실패하면 오류 메시지 토스트(error), 끝나면 성공·실패 모두 `invalidate` 키를 무효화(다른 운영진이 먼저 처리했을 수 있음, 앱 `useAdminMutation`과 같은 규칙). 401은 토스트 대신 아래 401 처리에 맡긴다.
  - `ADMIN_NAV: { group: string; items: { href: string; label: string; icon: Icon; badge?: 'requests' }[] }[]` — 06에서는 `처리할 일`(`/admin`)만 넣고, 07·08이 항목을 더한다. 아이콘은 `@phosphor-icons/react`(이미 의존성에 있음).
  - `AdminShell`이 하는 일:
    - `useAdminMe` 로딩 중 → 레일 자리 + 본문 줄 모양 자리 표시.
    - 401 → `router.replace('/admin/login?next=' + encodeURIComponent(지금 경로+쿼리))`.
    - 403 또는 role ≠ ADMIN → "운영진만 볼 수 있어요" 막는 화면(로그아웃 버튼 포함).
    - 그 밖의 오류 → 오류 메시지 + 다시 시도.
    - 401 전역 처리: `QueryCache`·`MutationCache` 구독(`useQueryClient().getQueryCache().subscribe`)으로 어떤 관리자 조회·쓰기든 `isAuthRequired`면 캐시를 비우고(`client.clear()`) 위와 같이 로그인으로 보낸다. 한 번만 보낸다(이미 보냈으면 다시 안 보냄).
  - `Rail`: 위 "● 벽헤는밤 운영", 그룹별 메뉴(지금 위치는 홀드 모양 표시가 `layoutId`로 미끄러짐, `aria-current="page"`), 아래 내 닉네임과 "로그아웃"·"모든 기기에서 로그아웃"(확인 대화상자). 로그아웃은 요청이 성공하거나 401이면 캐시를 비우고 `/admin/login`으로. 그 밖의 실패는 토스트.
  - 768px 미만은 `SmallScreenNotice`만 보인다(CSS 미디어 쿼리로 숨김/보임; 테스트는 두 요소가 모두 DOM에 있고 클래스로 갈리는지만 본다).
  - `next.config.ts` `headers()`에 `source: '/admin/:path*'`와 `source: '/admin'` 둘 다 `X-Robots-Tag: noindex`, `Cache-Control: no-store`.
  - `(console)/layout.tsx`: `'use client'` 셸을 감싸는 서버 레이아웃, `metadata = { title: '운영', robots: { index: false, follow: false } }`.

- [ ] **Step 1: 실패 테스트 작성**
  - AdminShell (`usePathname`·`useRouter`는 vi.mock):
    - `redirects to login with next when me is 401` → `replace('/admin/login?next=%2Fadmin')`.
    - `shows the blocked screen for a non-admin` (role MEMBER) → "운영진만 볼 수 있어요".
    - `renders the rail with my nickname for an admin`, 그리고 지금 메뉴에 `aria-current="page"`.
    - `redirects once when a later query fails with 401` — 셸 안 자식이 401 나는 쿼리를 둘 돌려도 `replace` 1번.
    - `logs out and goes to login` — `DELETE /web-sessions/current` 204 → `replace('/admin/login')`.
    - `treats a 401 logout as logged out` — 401이어도 같은 결과, 오류 토스트 없음.
    - `asks before logging out everywhere` — 확인 대화상자 뒤 `DELETE /web-sessions`.
  - use-admin-mutation: `invalidates keys after success and failure`, `shows the success toast`, `shows the error message toast`.
  - next-config: `adds noindex and no-store to admin pages` (`config.headers()` 결과에 두 source).
- [ ] **Step 2:** `pnpm test` → FAIL.
- [ ] **Step 3: 구현.**
- [ ] **Step 4:** `pnpm test && pnpm lint && pnpm typecheck` → PASS.
- [ ] **Step 5: 커밋** `Feat(web) : 관리자 웹 틀과 로그인 확인 추가`

### Task 5: 처리할 일 첫 화면 (`/admin`)

**Files:**
- Create: `apps/web/app/admin/(console)/page.tsx`, `apps/web/components/admin/TodoDashboard.tsx`, `apps/web/hooks/use-admin-todo.ts`, `apps/web/types/api/meetup.ts`
- Modify: `apps/web/lib/kst.ts`, `apps/web/components/admin/nav.ts` (승인 대기 배지 자리만, 항목은 07)
- Test: `apps/web/components/admin/__tests__/TodoDashboard.test.tsx`, `apps/web/lib/__tests__/kst.test.ts`

**Interfaces:**
- Consumes: `adminFetch`, `PageResponse`, `QueryState`.
- Produces:
  - `lib/kst.ts`에 `todayKst(now?: Date): string`(`YYYY-MM-DD`), `addDays(key: string, days: number): string`, `formatDateTime(iso: string): string` — `apps/mobile/lib/kst.ts`의 `formatDateTime`과 그것이 쓰는 `toDateKey`·`formatDay`·`formatTime`을 같은 계산으로 옮긴다(앱과 같은 문자열).
  - `types/api/meetup.ts`: `MeetupStatus = 'OPEN' | 'CANCELED'`, `MeetupSummaryResponse`(앱과 같은 필드).
  - `useAdminTodo()` → `{ pending, openInquiries, reportTargets, recentMeetups }` 각각 React Query 결과. 조회:
    - `/membership-requests?status=PENDING&page=0&size=1` → `totalElements`
    - `/inquiries?status=OPEN&page=0&size=1` → `totalElements`
    - `/report-targets?page=0&size=1` → `totalElements`
    - `/meetups?from=<오늘-7일>&to=<오늘>` → 끝난 시각(`endsAt ?? startsAt`)이 지금보다 이전이고 `status !== 'CANCELED'`인 것만, 늦게 끝난 순.
  - 화면: 건수 카드 셋(승인 대기 → `/admin/requests`, 답하지 않은 문의 → `/admin/inquiries`, 신고 → `/admin/reports`)과 "최근 끝난 벙" 목록(각 줄 → `/admin/meetups/{id}`, 문구 "참석 보정"). 건수는 홀드 모양 배지 안에서 바뀔 때 움직인다. 0이면 "없어요"로 차분히.

- [ ] **Step 1: 실패 테스트 작성**
  - kst: `todayKst uses Seoul date at 23:30 UTC` (UTC 2026-12-01T15:30Z → `2026-12-02`), `addDays crosses months`, `formatDateTime`이 앱 `kst.test.ts`의 같은 입력과 같은 문자열.
  - TodoDashboard:
    - `shows the three counts from totalElements` (12, 3, 0 → "12", "3", "없어요").
    - `lists only ended, not canceled meetups, newest first` — 어제 끝난 OPEN, 내일 OPEN, 사흘 전 CANCELED, 이틀 전 OPEN(endsAt null, startsAt 사용) → 어제 것, 이틀 전 것 순으로 2개.
    - `links each card to its page`.
    - `shows an empty message when no meetup ended this week` — "지난 7일 동안 끝난 벙이 없어요".
    - `keeps other cards when one count fails` — 문의 조회만 500이면 그 카드에만 다시 시도.
- [ ] **Step 2:** `pnpm test` → FAIL.
- [ ] **Step 3: 구현.** 시간 비교는 테스트에서 `vi.setSystemTime`으로 고정한다.
- [ ] **Step 4:** `pnpm test && pnpm lint && pnpm typecheck` → PASS.
- [ ] **Step 5: 커밋** `Feat(web) : 관리자 처리할 일 화면 추가`

### Task 6: 웹 규칙 문서

**Files:**
- Modify: `.claude/rules/web.md`

- [ ] **Step 1:** 다음을 반영한다(코드가 실제로 그런지 grep으로 확인한 뒤):
  - "애니메이션은 CSS `transform`·`opacity`만" → "애니메이션은 `transform`·`opacity`만, `prefers-reduced-motion`을 지킨다. 공개 페이지는 CSS, 관리자 화면은 `motion`(`motion/react`) 허용(루트 `MotionConfig reducedMotion=\"user\"`)."
  - "웹뷰 화면은 모바일 화면 폭 기준" 줄에 "관리자 화면(`app/admin/`)은 PC 폭 기준(768px 미만은 안내만)" 추가.
  - 관리자 호출: "관리자 API는 `adminFetch`(`X-Admin-Web: 1`)로만 부른다. 세션 쿠키는 `Path=/api`라 Next 서버는 세션을 모르니 로그인 확인은 클라이언트(`AdminShell`)에서 한다. 401은 `AdminShell`이 한 곳에서 로그인으로 보낸다."
  - 관리자 쓰기: "`hooks/use-admin-mutation.ts`로 하고, 되돌리기 어려운 동작은 `ConfirmDialog`를 거친다. 표는 `components/ui/DataTable`, 고르기 작업은 `BulkBar`."
- [ ] **Step 2: 커밋** `Docs : 관리자 웹 규칙 추가`

### Task 7: 앱 웹 로그인 화면과 탈퇴 오류 확인

**Files:**
- Create: `apps/mobile/app/admin/web-login.tsx`, `apps/mobile/lib/web-login-api.ts`, `apps/mobile/types/api/web-login.ts`
- Modify: `apps/mobile/app/admin/index.tsx` (메뉴 맨 아래 `{ label: '웹 로그인', href: '/admin/web-login' }`)
- Test: `apps/mobile/__tests__/admin-web-login.test.tsx`, `apps/mobile/__tests__/admin-menu.test.tsx`(목록에 한 줄), `apps/mobile/__tests__/settings.test.tsx`(탈퇴 테스트가 있는 파일)

**Interfaces:**
- Produces:
  - `types/api/web-login.ts`: `interface WebLoginCodeResponse { code: string; expiresAt: string }`.
  - `webLoginApi.create(): Promise<WebLoginCodeResponse>` — `POST /web-login-codes`.
  - 화면: 들어오면 코드를 한 번 받는다. 코드를 `K7Q2-MX4P`처럼 4자마다 `-`를 넣어 크게(고정폭 숫자) 보여 주고, `expiresAt`까지 남은 초를 `useNow`로 1초마다 줄여 "58초 남았어요"로 보인다. 0이 되면 코드를 지우고 "시간이 지났어요"와 "새 코드 받기" 버튼. 버튼을 눌러야만 새로 받는다(자동 반복 없음). 받는 중에는 버튼 로딩. 안내 "PC에서 관리자 웹 주소를 열고 이 코드를 넣으세요." 와 주소 `${config.webUrl}/admin`. 받기 실패는 `ErrorBanner`로 `message`.
- 탈퇴: `app/settings/withdraw.tsx`는 이미 `ErrorBanner`로 `message`를 보이고 `submit`이 실패하면 화면을 닫지 않는다. 코드는 바꾸지 않고 테스트만 더한다.

- [ ] **Step 1: 실패 테스트 작성**
  - admin-web-login (jest fake timers, `startAs('ADMIN')`, `mockServer`로 `POST /web-login-codes` → `{ code: 'K7Q2MX4P', expiresAt: 지금+60초 }`):
    - `shows the code with a dash and the address` — "K7Q2-MX4P", 주소 텍스트.
    - `counts down every second` — 처음 "60초 남았어요", 1초 뒤 "59초 남았어요".
    - `hides the code after it expires and asks again only on press` — 60초 뒤 코드 없음, "새 코드 받기" 보임, 요청 횟수 1; 누르면 2.
    - `shows the error message when the request fails` (403 `AUTH_FORBIDDEN`).
  - admin-menu: `['웹 로그인', '/admin/web-login']` 추가.
  - withdraw: `keeps the screen and shows the message when the last admin withdraws` — 기존 탈퇴 테스트가 쓰는 경로(`userApi.withdraw`)가 409 `USER_WITHDRAW_LAST_ADMIN` "운영진이 한 명은 있어야 해요. 다른 회원을 운영진으로 지정한 뒤 탈퇴해 주세요." → 문구가 보이고 경로는 그대로.
- [ ] **Step 2:** `cd apps/mobile && pnpm test __tests__/admin-web-login.test.tsx` → FAIL.
- [ ] **Step 3: 구현.** 라우트를 추가했으니 typecheck 전에 `.expo/types`를 다시 만든다(규칙 문서 참고).
- [ ] **Step 4:** `pnpm lint && pnpm typecheck && pnpm test` → PASS.
- [ ] **Step 5: 커밋** `Feat(mobile) : 운영진 웹 로그인 코드 화면 추가`

### Task 8: 로컬 브라우저 확인

**Files:** 없음(고친 것이 생기면 해당 파일과 테스트).

- [ ] **Step 1:** API를 local 프로필로 띄운다(`cd apps/api && ./gradlew bootRun`, DB는 `application-local.yml` 설정을 따른다). 띄울 수 없으면 원인을 적고 멈춘다(추측으로 우회하지 않는다). 시드 ADMIN이 없으면 로컬 DB에서만 한 명을 ADMIN으로 지정하고 방법을 보고서에 적는다.
- [ ] **Step 2:** `cd apps/web && pnpm dev`(포트 3000 — API의 local 허용 Origin이 `http://localhost:3000`). `POST http://localhost:8080/api/v1/dev/web-login-codes?userId=<ADMIN id>`로 코드를 받는다.
- [ ] **Step 3:** Playwright로 확인하고 스크린샷을 남긴다:
  - `/admin` → 로그인으로 감(`next=%2Fadmin`) → 코드 입력 → 처리할 일.
  - 쿠키 `tcn_admin`이 `Path=/api`, `HttpOnly`, `SameSite=Strict`.
  - 로그아웃 → 로그인 화면, 다시 `/admin` → 로그인으로.
  - 폭 1280·900·700px, 라이트·다크(`emulateMedia colorScheme`), `prefers-reduced-motion: reduce`.
  - 키보드만으로 로그인·메뉴 이동·로그아웃 확인 대화상자.
- [ ] **Step 4:** 발견한 문제는 고치고 테스트를 더한 뒤 `pnpm lint && pnpm test`. 띄운 서버는 모두 끈다.
- [ ] **Step 5:** 고친 것이 있으면 커밋 `Fix(web) : <무엇>`.
