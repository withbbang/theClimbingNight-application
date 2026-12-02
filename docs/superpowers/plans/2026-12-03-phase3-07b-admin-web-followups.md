# 관리자 웹 07 후속 정리 (계획 07b) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 계획 06·07의 리뷰에서 병합을 막지 않아 넘긴 지적을 모두 처리한다(사용자 결정, 2026-12-03). 계획 08을 쓰기 전에 끝낸다.

**Architecture:** 새 기능은 없다. API 4건은 각 서비스·저장소 안에서 고치고, 웹은 먼저 중복 부품을 모은 뒤(Task 2) 그 위에서 동작 수정(Task 3)·시각 다듬기(Task 4)를 한다. 브랜치는 아직 dev에 병합하지 않은 `feat/admin-web-members`를 그대로 쓴다(07과 함께 리뷰·병합).

**Tech Stack:** Spring Boot / JPA / JUnit 5 · Next.js 16 / React 19 / TanStack Query 5 / Tailwind 4 / Vitest · Expo / jest-expo.

**Spec:** `docs/superpowers/specs/2026-12-02-phase3-admin-web-design.md` (7-1 회원 목록 정렬, 9-3 화면 규칙). 지적 원문: 07 작업 기록 사본 `/private/tmp/claude-501/-Users-gim-yeongseon-Desktop-code-theClimbingNight-application/d66bf001-8edc-44d3-8c14-b6fa2921907d/scratchpad/plan07-ledger.md`(지워졌으면 이 계획이 정본).

## Global Constraints

- CLAUDE.md, `.claude/rules/api.md`·`web.md`·`mobile.md`·`testing.md`를 따른다. pnpm만, `.env*` 금지, 새 의존성 없음.
- API: 잠금 순서·"잠글 행을 엔티티로 먼저 읽지 않기" 규칙(api.md 18~19행). 동시성 수정은 실제 DB 경합 테스트(`assertBlocked`)나 그에 준하는 테스트로 보인다. 커밋 전 `cd apps/api && ./gradlew test`.
- 웹: 커밋 전 `cd apps/web && pnpm lint && pnpm typecheck && pnpm test`. 모바일을 건드리면 `cd apps/mobile && pnpm lint && pnpm typecheck && pnpm test`.
- 동작은 바꾸지 않는 정리(Task 2)는 기존 테스트가 그대로 통과해야 한다. 테스트를 고쳐서 맞추지 않는다.
- 커밋: `Type(scope) : 제목`(50자 이내), 트레일러 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. 탈퇴 잠금을 줄인 뒤에도, 마지막 운영진의 탈퇴와 동시 강등·승급이 겹칠 때 운영진이 0명이 되지 않는다. (Task 1 경합 테스트)
2. 공통 부품으로 옮긴 뒤에도 각 화면의 오류·다시 시도·고르기·검색 지연·쓰기 뒤 초점이 그대로다. (Task 2 — 기존 테스트 무변경 통과)
3. 필터를 바꾼 직후 흐린 이전 줄로 일괄 작업을 할 수 없다. (Task 3 테스트)
4. 검색어 `%`·`_`·`\`는 글자 그대로 찾는다. (Task 1 테스트)

---

### Task 1: API 정리 4건

**Files:** `membership/repository/MemberStatsQueryRepository.java`(+ 검색어를 넘기는 서비스), `auth/websession/WebLoginRateLimiter.java`, `auth/websession/WebSessionService.java`·`WebLoginCodes.java`, `user/service/UserService.java`(+ `UserRepository` 프로젝션 조회), 각 테스트.

- [ ] **LIKE 이스케이프:** 회원 검색어의 `\`·`%`·`_`를 이스케이프하고 두 `like`에 `escape '\'`를 붙인다. 테스트: `a_b`로 찾으면 `axb`는 안 나오고 `a_b`만, `%`는 `%`가 든 닉네임만. 같은 패턴의 다른 검색(명부 `GET /roster-members?q`, 그 밖에 `concat('%', :q, '%')`를 grep)도 같이 고치고 보고한다.
- [ ] **시도 제한 정리 경쟁:** 정리 중에 지운 deque에 기록이 들어가 세어지지 않는 경쟁을 없앤다(예: `acquire` 전체를 `attempts.compute(ip, …)` 안에서, 정리는 키별 `computeIfPresent`로 비면 null). 테스트: 정리가 도는 상황에서 같은 IP가 한도를 넘으면 `AUTH_WEB_CODE_RATE_LIMITED`.
- [ ] **코드 교환 롤백:** `exchange`가 DB 단계에서 롤백되면 꺼낸 로그인 코드를 되살린다(남은 유효 시간 그대로, `TransactionSynchronization.afterCompletion`의 롤백 상태에서). 성공·코드 무효(`AUTH_WEB_CODE_INVALID`) 경로는 지금과 같다. 테스트: 사용자 잠금 단계에서 예외 → 같은 코드로 다시 교환 성공.
- [ ] **탈퇴 잠금 줄이기:** `UserService.withdraw`는 대상이 ADMIN일 때만 `findActiveAdminsAndUserForUpdate`, 아니면 대상 행만 `findByIdForUpdate`. 역할은 잠그기 전에 엔티티가 아닌 프로젝션으로 읽는다. 읽은 뒤 잠그기 전에 승급된 경우(잠근 행이 ADMIN)를 처리하는 방법을 정하고(예: 잠근 행이 ADMIN이면 운영진 전체 잠금으로 다시 판정) 교착 가능성을 보고서에 적는다. 테스트: 일반회원 탈퇴가 다른 운영진 행을 잠그지 않음(실제 DB `assertBlocked` 반대 확인), 마지막 운영진 탈퇴는 지금처럼 거절, Review Focus 1.
- [ ] `./gradlew test` 통과 → 커밋(`Fix(api) : …`, 주제별 1~2개).

### Task 2: 웹 공통 부품 모으기 (동작 변화 없음)

**Files:** 새 `components/admin/SectionError.tsx`, `components/admin/Segmented.tsx`, `hooks/use-debounced-value.ts`; `hooks/use-admin-mutation.ts`; 회원·운영진·승인·명부·블랙리스트 화면과 훅.

- [ ] 오류 블록 6벌(TableError·SectionError·ListError, RosterTable·PenaltyDetail 안의 것)을 `SectionError({ error, onRetry, title? })` 하나로.
- [ ] 고르기 묶음 2벌(MemberTable Segmented, RosterTable 안의 것)을 `Segmented<T>({ label, options, value, onChange })` 하나로(`aria-pressed` 버튼 묶음 유지).
- [ ] 300ms 검색 지연 3벌(MemberTable, RosterTable, RosterSearch)을 `useDebouncedValue(value, 300)` 하나로. 조건이 바뀌면 페이지 0·고른 줄 비우기는 각 화면이 지금처럼.
- [ ] "다시 받은 뒤 끝내기" 4가지(useRefetchAfter, useDemoteAdmin, useRevokePenalty, useMemberBulkWrite, useUpdateNote)를 `useAdminMutation`의 `awaitInvalidate?: QueryKey[]` 옵션으로: mutationFn이 끝난 뒤(성공·실패 모두) 그 키들을 무효화하고 다시 받기를 기다린 다음 settle한다. **401이면 다시 받지 않는다**(지금 `onSettled` 원칙과 같게 — 메모 저장이 401에도 다시 받던 문제가 여기서 함께 없어진다).
- [ ] 기존 테스트 무변경 통과(import 경로만 바뀌는 것은 허용), 새 부품·훅 단위 테스트, `use-admin-mutation` 401 비재조회 테스트. 커밋 `Refactor(web) : 관리자 화면 공통 부품 모으기`.

### Task 3: 웹 동작 수정

- [ ] 회원 표: `isPlaceholderData`(조건 변경 뒤 새 목록 전)이면 고르기·일괄 막대를 끈다(체크박스 비활성, 일괄 버튼 없음). 테스트: 필터 변경 → 응답 보류 중 체크박스 비활성 → 응답 뒤 활성.
- [ ] 회원 표: 블랙리스트 열에 최근 3개월 정렬(`penaltyRecent`) 추가 — 열을 "전체"·"최근" 두 정렬 머리글로 나누거나 열 안에 정렬 두 개. 설계 7-1. 테스트: 요청 `sort=penaltyRecent%2Casc`.
- [ ] 승인 대기: 일괄 승인 확인 설명에 이 페이지의 `bulkApprovable` 건수("이 페이지에서 N건 포함"). 테스트.
- [ ] 블랙리스트 상세: 처리 중에는 다른 줄의 '기록 취소' 버튼을 `aria-disabled`로 막아, 앞 요청의 onSettled가 새 상자를 닫지 않게. 테스트.
- [ ] CSV: 업로드 중에 파일을 고르면 그 선택을 받지 않는다(입력 `aria-disabled`·`onPick` 가드) — 결과와 고른 파일이 엇갈리지 않게. 테스트.
- [ ] `run-each`·회원 일괄 쓰기 외에 셸 401 처리와 겹치는 곳이 없는지 확인만 하고 보고.
- [ ] 커밋 `Fix(web) : …`.

### Task 4: 시각 다듬기 (브라우저 확인 필수)

- [ ] 좁은 레일(아이콘만): 대기 배지와 현재 위치 점이 아이콘에 겹치지 않게 자리 조정.
- [ ] 다크 모드: 운영진 등급 배지 테두리(표 면과 구분되게, 토큰만), 체크박스 색(`accent-text`가 다크에서도 적용되는지 — 안 되면 `color-scheme`·토큰 확인), BulkBar·Toast·ConfirmDialog 그림자가 다크에서 보이게(`--shadow-rail` 다크 값 또는 테두리 보강).
- [ ] 로컬 API(18080 가능) + 쿠키로 1280·900·800px × 라이트·다크 스크린샷을 scratchpad에 남기고 보고서에 대비 수치를 적는다. 서버는 끄고 포트 확인.
- [ ] 커밋 `Fix(web) : …`(Style은 형식만 바꾸는 타입이라 쓰지 않는다).

### Task 5: 테스트 위생

- [ ] 고정 대기 제거: AdminShell 테스트의 `setTimeout(…, 50)` 6곳 → 조건(`meCalls` 등)을 `waitFor`로, Rail 테스트 `setTimeout(0)` → `waitFor`.
- [ ] 빠진 경우 추가: 을/를(받침 있음 "을", 한글 아님 "을(를)"), 실패 토스트 3개 초과 "그 밖에 N명도 하지 못했어요.", ReasonDialog·NoteEditor의 조합 중 Esc 무시, NoteEditor 처리 중 취소 무시, 블랙리스트 상세 빈 기록·전부 취소, 날짜를 `formatDate(...)` 결과로 정확히 단언, BulkBar 사라지는 중 다시 고르면 막대가 다시 켜지고 `inert`가 빠짐.
- [ ] 커밋 `Test(web) : …`.

### Task 6: 06에서 남은 것

- [ ] 모바일 웹 로그인 카운트다운이 한 프레임 60초 넘게 보이는 것: 표시 값을 `Math.min(ttl, …)`으로 묶거나 첫 렌더 계산을 고친다. 테스트(jest-expo).
- [ ] `motion`이 공개 페이지 번들에 들어감: 루트 `app/providers.tsx`의 `MotionConfig`를 관리자 레이아웃 쪽으로 옮겨 공개 페이지가 `motion/react`를 불러오지 않게. `pnpm build` 출력에서 공개 라우트 첫 로드 JS가 줄었는지(또는 motion 청크가 빠졌는지) 숫자로 보고. 관리자 화면의 `reducedMotion="user"`는 유지(테스트 헬퍼 포함).
- [ ] 커밋.
