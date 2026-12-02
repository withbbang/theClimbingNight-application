---
paths:
  - "**/*.test.ts"
  - "**/*.test.tsx"
  - "**/*.spec.ts"
  - "**/*Test.java"
  - "**/*Tests.java"
  - "**/__tests__/**"
  - "apps/web/e2e/**"
---
# 테스트 규칙

- 테스트 이름은 행동을 서술한다. Java: `정원이_찬_벙에_신청하면_409다()`, TS: `it("shows an error when the request fails")`.
- 난수·시간에 기대는 로직은 **시드·시계 고정**(Random·Clock 주입)으로 결정적으로 만든다. "여러 번 돌려서 대체로 맞다" 식의 확률적 단언 금지.
- 경계값 필수: 최솟값·최댓값, 빈 값·null, 허용 한도 바로 안쪽과 바깥(400). 참석률 집계는 기간 경계(분기·월·주의 첫날과 마지막 날)를 꼭 넣는다.
- 외부 I/O(DB, HTTP, 시계, R2, FCM)는 모킹. 테스트에서 실제 네트워크 호출 금지.
- mobile: jest-expo + React Native Testing Library. 사용자 관점(`getByRole`, `getByText`)으로 쿼리, `testID`는 최후 수단.
- 앱 Jest에는 React Compiler가 적용되지 않는다. 메모 때문에 생기는 버그는 화면 테스트로 재현되지 않으니 단위 테스트로 잡는다.
- 앱 화면 테스트에서 쿼리 상태 변화는 `flush()` 뒤에야 화면에 반영된다. `AppState.addEventListener`는 이미 mock이니 `mockRestore`하지 않는다.
- 앱 Jest는 `jest.setup.ts`에서 `@/lib/dm-socket`을 전역 mock한다(가짜 소켓, 기본 'connecting'). 연결이 열린 상태가 필요하면 `FakeWebSocket.last().open()`을 부르고, 그 직후 목록·배지·방 정보를 한 번 더 받는 것을 감안한다. 열지 않으면 DM 대체 조회(방 10초, 목록·배지·방 정보 30초)가 돈다.
- web: Vitest + Testing Library. `data-testid`는 최후 수단.
- web: 고정 대기나 `isFetching()` 유휴 대기 대신 끝 상태의 긍정 신호(보이는 요소, 요청 수)를 기다린 뒤 부정 단언을 한다. 막는 처리를 검사하는 테스트는 그 처리를 잠시 지워 실패하는지 확인한다.
- api: JUnit 5 + AssertJ. `assertThat(...)` 체인 사용, `assertEquals` 금지.
- 테스트 하나에 검증 주제 하나. given / when / then 주석으로 구획.
- 실패하는 테스트를 `skip` / `@Disabled` 로 덮지 않는다. 고치거나 이유를 적고 사용자에게 알린다.
- 앱 jest 실행 끝의 "worker process has failed to exit gracefully"는 기존 현상이다. 새로 생긴 경고로 보지 않는다.
