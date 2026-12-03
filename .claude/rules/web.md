---
paths:
  - "apps/web/**"
---
# apps/web — Next.js / React / TypeScript

역할: 앱 안 웹뷰로 여는 화면(공지·소개·약관·굿즈, 로그인 없는 읽기 전용)과 운영진용 관리자 페이지.

- **App Router**. 서버 컴포넌트가 기본, 상호작용(이벤트·훅)이 필요한 파일에만 `"use client"`.
- 데이터는 클라이언트 React Query로 조회. 호출은 같은 주소의 `/api/*` 상대 경로만. 서버 컴포넌트는 데이터 API를 호출하지 않는다.
- API 호출은 `lib/api.ts`의 래퍼를 통해서만. 컴포넌트에서 `fetch` 직접 호출 금지.
- 상태: 서버 상태는 React Query. 전역 UI 상태가 정말 필요할 때만 Redux Toolkit 도입, 그 전엔 로컬 state.
- 웹뷰 화면은 모바일 화면 폭 기준으로 만들고(관리자 화면 `app/admin/`은 PC 폭 기준, 768px 미만은 안내만), 다른 사이트 링크는 `ExternalLink`로 연다 (앱이 시스템 브라우저로 넘김). 앱과 주고받는 메시지가 생기면 `apps/mobile/types/bridge.ts`와 같은 타입을 쓴다.
- 소개·굿즈·약관 문안은 `content/`에 둔다. 정해지지 않은 값은 `[확인 필요: 무엇]`으로 적고 지어내지 않는다 (남아 있으면 배포하지 않음. `docs/content-todo.md`에도 적음). 개인정보처리방침은 `apps/api`가 실제로 저장·삭제하는 것과 맞춘다.
- 색은 `app/globals.css`의 변수만 쓴다. 값은 `apps/mobile/lib/theme.ts`와 같게 유지한다. 코드에 색 hex를 쓰지 않는다. 애니메이션은 `transform`·`opacity`만, `prefers-reduced-motion`을 지킨다. 공개 페이지는 CSS, 관리자 화면은 `motion`(`motion/react`) 허용. `MotionConfig reducedMotion="user"`와 `ToastProvider`는 `app/admin/layout.tsx`에 있고, 공개 페이지는 `motion`·토스트를 불러오지 않는다.
- 운영진이 쓴 마크다운은 `components/notice/Markdown.tsx`로만 그린다 (`rehype-raw` 금지).
- 관리자 페이지는 `app/admin/` 아래. 권한 검사는 API가 하고, 웹은 `AUTH_FORBIDDEN`을 받으면 막는 화면만 보여준다.
- 디렉토리: `app/`(라우트) · `components/ui/`(범용) · `components/<feature>/`(도메인) · `hooks/` · `lib/` · `types/api/`.
- 파일명: 컴포넌트 `PascalCase.tsx`, 훅 `use-xxx.ts`, 그 외 `kebab-case.ts`.
- 타입: `any` 금지. API 응답 타입은 `types/api/`에 두고 백엔드 DTO 이름(`XxxResponse`)과 일치시킨다.
- 스타일: Tailwind만. 인라인 `style={}` 금지. 공통 변형은 `cva` 또는 유틸 함수로.
- import 순서: react → next → 외부 패키지 → `@/` 절대경로 → 상대경로. 절대경로는 `@/`만 사용.
- 접근성: 버튼은 `<button>`, 링크는 `<Link>`. `div onClick` 금지.
- `react-hooks/set-state-in-effect` lint가 effect 안 setState를 막는다 → 상태를 effect로 동기화하지 말고 렌더에서 파생해 쓴다.
- 관리자 API는 `adminFetch`(`X-Admin-Web: 1`)로만 부른다. 세션 쿠키는 `Path=/api`라 Next 서버는 세션을 모르니 로그인 확인은 클라이언트(`AdminShell`)에서 한다. 401은 `AdminShell`이 한 곳에서 처리한다. 내 정보(`['admin','me']`)의 401은 바로 로그인으로 보내고, 다른 요청의 401은 내 정보를 다시 받아 그것도 401일 때만 보낸다(쿠키를 받지 않는 API의 401을 만료로 오해하지 않게).
- 로그인 `next` 쿼리 값은 `lib/safe-next.ts`의 `safeNext`로만 쓴다.
- 관리자 쓰기는 `hooks/use-admin-mutation.ts`로 하고, 되돌리기 어려운 동작은 `ConfirmDialog`를 거친다. 표는 `components/ui/DataTable`, 고르기 작업은 `BulkBar`.
- 사유를 받는 확인(거절·기록 취소 등)은 `components/admin/ReasonDialog`로 한다.
- 쓰기 뒤 목록을 다시 받은 다음 끝내야 하면 `useAdminMutation`의 `awaitInvalidate`, 오류 블록은 `SectionError`, 고르기 묶음은 `Segmented`, 검색 지연은 `useDebouncedValue`를 쓰고 새로 만들지 않는다.
- 여러 명 쓰기는 `lib/run-each.ts`의 `runEach`로 차례로 보낸다. 실패해도 계속하고 결과는 이름별로 알린다. 단, 첫 401에서 멈추고 남은 항목은 실패로 넘겨 한 번만 알린다.
- 검색어·기간·등급·정렬 등 표를 바꾸는 조건이 바뀌면 페이지를 0으로, 고른 줄을 비운다.
- 줄이 사라지는 쓰기는 다시 받은 뒤 닫고, 확인 상자에 `returnFocus`로 표 제목(h1)을 넘겨 초점이 `body`로 빠지지 않게 한다.
- 남색 레일 면(Rail·BulkBar·로그인 카드)에는 `.on-rail`을 붙인다. 안에서 포커스 윤곽은 `--rail-text`, `--danger`는 `#ff9b91`, `--on-danger`는 `#101a2e`가 된다.
- 위험 버튼은 `adminDangerButtonClass`(`bg-danger text-on-danger`). 위험색 위에 `text-surface`를 쓰지 않는다.
- `ConfirmDialog`는 처리 중에도 확인 버튼을 포커스 가능하게 두고(`aria-disabled`) Esc·Tab이 동작하게 한다.
- 토스트 컨테이너(`Toast`)가 polite 라이브 영역이고, 오류 토스트만 `role="alert"`.
- 벙 시각은 서울 시각으로 보내고 보인다. 날짜·시각 입력의 변환은 `lib/kst.ts`의 `kstToIso`·`isoToKst`로만 한다(기기 시간대·`new Date(문자열)`·`Intl` 금지). 운영진 PC가 다른 시간대여도 같게 나와야 한다.
- 만드는 요청(벙 개설·복제, 공지 작성)의 실패 알림은 `lib/error-message.ts`의 `createErrorMessage`로 한다. 응답 없이 끝나면(`CLIENT_TIMEOUT`·`CLIENT_NETWORK`) "이미 올라갔을 수 있어요"라고 알려 두 번 만들지 않게 한다.
- 표에서 고를 수 없는 줄(참석 기록이 없는 신청자 등)은 `DataTable`의 `isSelectable`로 막는다. 체크박스를 따로 숨기지 않는다.
- 앱과 같은 화면 규칙(벙 단계에 따른 버튼, 신고 조치 종류·문구 등)은 앱 파일을 출처로 옮기고, 출처 파일을 주석에 적는다(예: `lib/meetup-stage.ts`는 앱 `meetupPhase`).
- 쓰기가 다른 화면의 데이터도 바꾸면(블랙리스트 ↔ 벙 신청자 ↔ 회원 표, 자격 해제 → 벙 신청 취소) 그 화면의 쿼리 키도 무효화한다. 키는 각 훅이 export한 상수(`ADMIN_TODO_KEY` 등)로 쓴다.
- 만든 뒤 다른 화면으로 넘어가는 쓰기는 `isPending || isSuccess`로 잠가, 이동 전에 다시 눌러도 두 번 보내지 않게 한다.
- 5분짜리 presigned 이미지(격리본·DM 사진)는 `loading="eager"`로 받고, 그 목록은 만료 전에 다시 받는다(`refetchInterval`).
- 시각이 지나면 바뀌는 버튼(벙 단계 등)은 `hooks/use-now-at-boundaries.ts`로 경계 시각에 다시 그린다.
- 일괄 처리 중 줄 단위 버튼을 잠글 때는 일괄 쓰기에 `useAdminMutation`의 `mutationKey`를 주고, 줄 쪽에서 `useIsMutating({ mutationKey })`로 본다.
- 마크다운 본문(공지 등)은 원문 그대로 보낸다. `trim()`은 빈 값 검사에만 쓰고, 제목만 다듬어 보낸다.
