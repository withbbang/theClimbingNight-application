# DM 실시간 받기·푸시 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** DM 메시지를 WebSocket으로 바로 받고, 앱 밖에서는 푸시로 알린다. 02의 임시 3초·15초 조회를 이벤트로 바꾼다.

**Architecture:** 보내기는 지금처럼 REST다. api는 커밋 뒤 이벤트를 `dmEventExecutor`에서 사용자별 WebSocket 연결(메모리)로 보낸다. 앱은 연결 하나(`lib/dm-socket.ts`)로 이벤트를 받아 React Query 캐시를 고치고, 다시 연결될 때와 방에 들어갈 때 `after=`로 빈 곳을 채운다. 새 메시지 푸시는 `dmPushExecutor`가 따로 보낸다. 사진 메시지(9장, `dm.image.failed`)는 계획 04.

**Tech Stack:** Spring Boot 4.1.2(Spring Framework 7) `spring-boot-starter-websocket`(STOMP·SockJS 없음, 순수 `TextWebSocketHandler`) · Tomcat · JUnit5/AssertJ · Expo SDK 58 / RN 0.88 기본 `WebSocket` · TanStack Query 5 · jest-expo

**Spec:** `docs/superpowers/specs/2026-11-30-phase3-dm-design.md` (10·11·12·17·18장). 앞 계획 `2026-11-30-phase3-01-dm-api.md`, `2026-11-30-phase3-02-dm-app.md`, 디자인 방향 `2026-11-30-phase3-02-dm-app-design.md`.

## 이 계획에서 정한 것 (설계와 다르거나 설계가 비워 둔 것)

| 항목 | 결정 | 이유 |
|---|---|---|
| `DmMessageUpdatedEvent`의 status | 이벤트에 담지 않는다. 리스너가 커밋 뒤 메시지를 다시 읽는다 | 같은 메시지가 짧은 사이에 두 번 바뀌어도 두 이벤트 모두 마지막 상태를 보낸다. 상태 계산(DELETED 포함)을 `DmMessageMapper` 한 곳에 둔다 |
| `dm.message.updated` 내용 | 설계의 `{roomId, messageId, status}` 대신 `{roomId, message}`(created와 같은 모양) | 복원(HIDDEN→VISIBLE)이면 앱이 본문을 다시 받아야 한다. 메시지째 주면 앱이 id로 바꾸기만 한다 |
| 사람마다 다른 내용 | created의 `message.clientMessageId`는 보낸 사람에게만 담는다(REST와 같음). 나머지는 모두 같은 내용 | 보낸 사람의 다른 기기도 보내는 중 말풍선을 바꿀 수 있어야 한다 |
| 생존 확인 | 25초마다 WebSocket ping 프레임이 아니라 글 이벤트 `{"type":"ping"}` | RN JS는 ping 프레임을 볼 수 없다. 앱이 60초 동안 아무것도 못 받으면 끊긴 것으로 보고 다시 연결한다(반쯤 열린 TCP 대비) |
| 이벤트 봉투 | `{"type":"dm.message.created","data":{…}}` | REST 응답 래퍼의 `data`와 맞춤. `api-conventions`에 적는다 |
| 연결 수 | 한 사용자 최대 5개. 넘으면 가장 오래된 연결을 닫는다(코드 4001) | 기기 여러 대는 허용하되 새는 연결이 쌓이지 않게 |
| 닫는 코드 | 4000 연결 1시간 만료, 4001 연결 수 초과, 4003 탈퇴 | 앱은 코드와 상관없이 다시 연결한다(탈퇴면 티켓 발급이 401 → 기존 로그아웃 흐름) |
| Origin | `setAllowedOriginPatterns("*")` | 쿠키가 아니라 일회용 티켓으로 인증하므로 다른 사이트에서 연결해도 얻을 게 없다. RN이 보내는 Origin이 플랫폼마다 달라 막으면 오동작한다 |
| 스케줄러 | ping·1시간 정리용 스케줄러는 **빈으로 등록하지 않고** 연결 관리자 안에서 만든다 | `TaskScheduler` 빈이 생기면 Boot의 `taskScheduler` 자동 설정이 물러나 모든 `@Scheduled` 작업이 그 스케줄러로 옮겨 간다(`TaskSchedulingConfigurations`: `@ConditionalOnMissingBean({TaskScheduler, ScheduledExecutorService})`). 순수 WebSocket은 스케줄러가 필요 없다(`WebSocketConfigurationSupport`는 SockJS일 때만 만든다. spring-websocket 7.0.9 소스 확인, Task 2에서 4.1.2 기준으로 다시 확인) |
| 안 읽은 수 N 쿼리 | 방별 `countUnread` N번 → 방 묶음 한 번(`GROUP BY room_id`), 100 상한은 Java에서 | 이벤트마다 배지를 다시 받게 되므로. 대신 방마다 LIMIT 100으로 끊던 읽기가 없어져 오래 안 읽은 방은 안 읽은 메시지 수만큼 인덱스 범위를 읽는다(동호회 규모에서 문제없음) |
| 앱의 배지·목록 다시 받기 | 이벤트가 오면 바로가 아니라 1초 안의 것을 묶어 한 번 | 단체방이 빠르게 오가도 요청이 메시지 수만큼 늘지 않게 |
| 02 임시 조회 | 3초 `after` 조회·15초 최신 20개·15초 방 정보 조회는 **연결이 열려 있으면 모두 없앤다**. 연결이 안 열린 동안만 방은 10초 `after`, 목록·배지는 30초 | 연결이 계속 실패하는 환경(Cloudflare WebSocket 꺼짐 등)에서도 메시지가 아예 안 오지는 않게 |
| 단체방 푸시 제목 | 방 이름이 없으면 `단체 대화방` | 받는 사람마다 이름을 다르게 만들지 않는다. 출시 전 문구 확인 대상 |
| 푸시 본문 | 50자(코드 포인트) 넘으면 50자 + `…` | |
| 새 환경변수 | 없음 | 값은 모두 상수. 생기면 CLAUDE.md의 다섯 곳 규칙 |

## Global Constraints

- `.claude/rules/api.md`·`mobile.md`·`testing.md` 전부. 특히 잠금 순서(users → 방 → 자식), `Clock`·`SecureRandom` 빈 주입, Service 클래스 `@Transactional(readOnly = true)`(`ServiceTransactionConventionTest`가 검사), 생성자 주입, DTO는 record.
- 커밋 뒤 작업은 `PushNotifier`처럼 **새 읽기 전용 트랜잭션(REQUIRES_NEW)** 에서 읽고 트랜잭션 밖에서 보낸다. 실패·큐 넘침은 `PushEventListener.dispatch`처럼 예외 객체 없이 `FailureSummary`만 로그.
- 값: 티켓 30초·일회용, 연결 최대 1시간, ping 25초, 앱 무응답 판정 60초, 재연결 1·2·4·8·16·30초(30초 상한, 열리면 1초로 초기화), `dmEventExecutor` 스레드 1·큐 2000, 보내기 버퍼 10초·512KB(넘으면 그 연결만 닫음), `dmPushExecutor` 스레드 1·큐 1000, 같은 방·같은 받는 사람 푸시 5초에 1번, 연결 사용자당 5개.
- 경로: WebSocket `/api/v1/dm/ws?ticket=…`, 티켓 `POST /api/v1/dm/ws-tickets` → `{ ticket, expiresAt }`.
- 워커 프로필(`web-application-type: none`)에서는 WebSocket 관련 빈이 하나도 뜨지 않는다(`@ConditionalOnWebApplication(type = SERVLET)`).
- 푸시 data: `{ type: 'DM_MESSAGE', roomId }`. 문구: 1:1 제목 = 보낸 사람 닉네임, 본문 = 글 앞 50자 / `사진을 보냈어요`. 단체 제목 = 방 이름(없으면 `단체 대화방`), 본문 = `닉네임: …`. 시스템 메시지는 보내지 않는다.
- 알림 설정 화면 문구: 라벨 `메시지`, 설명 `새 메시지가 오면 알려 드려요. 대화방마다 따로 끌 수도 있어요.`
- api 테스트·빌드: context-mode 훅이 Bash의 `./gradlew`를 막는다. `ctx_execute`(shell)로 실행하고 결과는 `build/test-results/test/*.xml`로 센다.
- 커밋: `.gitmessage.txt` 형식 `Type(scope) : 제목`(50자 이내), 끝에 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. 커밋 전 바뀐 앱의 lint·test 통과.
- 화면 작업(Task 8)은 frontend-design, ui-ux-pro-max:design, taste-skill:redesign-skill을 먼저 불러 읽고 02 디자인 방향 문서를 따른다.

## Review Focus

1. **다시 연결된 직후 이벤트가 빈 곳 채우기보다 먼저 오는 경우.** 끊긴 사이 메시지 위로 새 메시지가 먼저 캐시에 들어와도, 빈 곳 채우기가 "가진 것 중 가장 큰 id"가 아니라 "빈틈없이 받은 곳(`syncedId`)" 뒤부터 받아 빠지는 메시지가 없어야 한다 → Task 6·7 테스트.
2. **내 메시지가 보내기 응답·created 이벤트·빈 곳 채우기 중 어느 순서로 와도 한 번만, "보내는 중"에 멈추지 않고** 보인다. 응답을 잃어도 이벤트로 바뀐다 → Task 6·7 테스트.
3. **쓴 티켓·만료 티켓·탈퇴한 사용자는 연결할 수 없고, 탈퇴하면 열린 연결이 바로 닫힌다** → Task 2 테스트.
4. **느린 기기 하나가 다른 사람 전송을 막지 않는다.** 버퍼가 넘친 연결만 닫히고 나머지는 계속 받는다 → Task 2 테스트.
5. **그 방을 보고 있으면 푸시가 뜨지 않고, 다른 방·다른 화면이면 뜬다.** 알림 끈 방·DM 알림 끔·보낸 사람 차단·5초 안 두 번째는 서버가 보내지 않는다 → Task 4·8 테스트.

---

### Task 1: 안 읽은 수를 방 묶음 한 번으로 세기 (api)

**Files:**
- Modify: `apps/api/src/main/java/com/theclimbingnight/dm/repository/DmMessageRepository.java` (`countUnread` → `countUnreadByRoom`), `apps/api/src/main/java/com/theclimbingnight/dm/service/DmRoomQueryService.java` (`list`, `unreadCount`)
- Test: `apps/api/src/test/java/com/theclimbingnight/dm/repository/DmMessageRepositoryTest.java`(있으면 추가, 없으면 생성), `apps/api/src/test/java/com/theclimbingnight/dm/service/DmRoomQueryServiceTest.java`

**Interfaces:**
- Produces: `List<DmUnreadCount> countUnreadByRoom(long viewerId, Collection<Long> roomIds, Collection<Long> blockedSenderIds)` — 네이티브 쿼리. `dm_room_members`(viewer, 활성)와 `dm_messages`를 조인해 `id > GREATEST(last_read_message_id, visible_from_message_id)`, 기존 `countUnread`의 조건(내 글·시스템·삭제·숨김·차단한 사람 제외)을 그대로 두고 `GROUP BY room_id`. `DmUnreadCount`는 `(long roomId, long count)` 인터페이스 프로젝션 또는 record. 0인 방은 결과에 없다. 서비스가 `Math.min(count, 100)`.
- 기존 `countUnread`는 지운다(다른 호출처 없음 확인).

- [ ] **Step 1:** 저장소 테스트 — 방 3개(안 읽음 2·0·150), 차단한 사람 글·시스템·삭제·HIDDEN_PENDING 제외, 나간 방은 결과에 없음, `visibleFrom`이 `lastRead`보다 크면 그 뒤부터 셈. 서비스 테스트 — `unreadCount`가 150인 방을 100으로 더함, `list`가 방마다 `unreadCount`를 채우고 저장소를 **한 번만** 부름(`verify(messages, times(1))`).
- [ ] **Step 2:** `ctx_execute`로 `./gradlew test --tests '*DmMessageRepositoryTest' --tests '*DmRoomQueryServiceTest'` → 실패 확인.
- [ ] **Step 3:** 구현. H2(MySQL 모드)와 MySQL 모두 되는 문법만(`GREATEST` 가능).
- [ ] **Step 4:** 같은 명령 통과, 이어서 `./gradlew test` 전체 통과.
- [ ] **Step 5:** 커밋 `Refactor(api) : DM 안 읽은 수를 한 번에 세기`.

### Task 2: WebSocket 연결 — 티켓·핸드셰이크·연결 관리·탈퇴 시 닫기·nginx (api·deploy)

**Files:**
- Modify: `apps/api/build.gradle`(`implementation 'org.springframework.boot:spring-boot-starter-websocket'`), `apps/api/src/main/java/com/theclimbingnight/dm/controller/DmRoomController.java` 또는 새 `DmSocketTicketController.java`(티켓 발급), `deploy/nginx/default.conf`, `deploy/README.md`(배포 뒤 확인 목록에 Cloudflare 대시보드 Network → WebSockets 켜짐 확인, `wss://…/api/v1/dm/ws` 연결 확인), `docs/architecture.md`(api 줄 "2단계부터 WebSocket" → 실제: `/api/v1/dm/ws`, 서버 한 대 메모리 연결 목록)
- Create (`com.theclimbingnight.dm.realtime` 패키지): `DmSocketConfig.java`(`@EnableWebSocket`, `@ConditionalOnWebApplication(type = SERVLET)`), `DmSocketTickets.java`(티켓 저장), `DmSocketHandshakeInterceptor.java`, `DmSocketHandler.java`(`TextWebSocketHandler`), `DmSocketRegistry.java`(사용자 → 연결 목록, ping·만료 정리, 보내기), `DmSocketWithdrawalListener.java`, `dto/DmSocketTicketResponse.java`
- Test: `apps/api/src/test/java/com/theclimbingnight/dm/realtime/DmSocketTicketsTest.java`, `DmSocketRegistryTest.java`, `apps/api/src/test/java/com/theclimbingnight/DmSocketIntegrationTest.java`(`@SpringBootTest(webEnvironment = RANDOM_PORT)` + `StandardWebSocketClient`), `apps/api/src/test/java/com/theclimbingnight/media/worker/WorkerContextTest.java`(단언 추가)

**Interfaces:**
- Produces:
  - `DmSocketTickets.issue(long userId): DmSocketTicketResponse(String ticket, OffsetDateTime expiresAt)` — `SecureRandom` 32바이트 base64url, `Clock`으로 30초. 발급할 때 만료된 것을 지우고, 한 사용자의 살아 있는 티켓이 5개를 넘으면 가장 오래된 것을 지운다. `OptionalLong consume(String ticket)` — 지우면서 꺼내고 만료면 빈 값.
  - `POST /api/v1/dm/ws-tickets` → 201 `ApiResponse<DmSocketTicketResponse>`. 로그인 필요(다른 DM 엔드포인트와 같은 방식), 탈퇴 사용자는 기존 인터셉터가 401.
  - 핸드셰이크 인터셉터: 쿼리 `ticket`을 `consume`하고, `UserRepository`로 활성 사용자인지 확인해 속성 `dmUserId`에 넣는다. 실패면 응답 401로 거절.
  - `DmSocketRegistry`: `void register(long userId, WebSocketSession raw)`(`ConcurrentWebSocketSessionDecorator(raw, 10_000, 512 * 1024, OverflowStrategy.TERMINATE)`로 감싸 보관, 6번째면 가장 오래된 것을 4001로 닫음, Tomcat 블로킹 전송 시간 제한 `org.apache.tomcat.websocket.BLOCKING_SEND_TIMEOUT`을 5000ms로 — 설치된 Tomcat 소스에서 키 이름 확인), `void unregister(WebSocketSession)`, `void send(Collection<Long> userIds, String json)`(보내다 예외면 그 연결만 닫고 계속), `void closeUser(long userId, CloseStatus status)`, `void sweep()`(모든 연결에 `{"type":"ping"}`, 연결된 지 1시간 넘은 것은 4000으로 닫음), `int connectionCount(long userId)`(테스트용). 내부에 `Executors.newSingleThreadScheduledExecutor`(데몬, 이름 `dm-socket-`)로 `sweep`을 25초마다. 빈이 아닌 이 실행기는 `@PreDestroy`에서 끈다.
  - `DmSocketHandler`: 연결되면 `register`, 닫히면 `unregister`, 클라이언트가 보낸 글은 무시.
  - `DmSocketWithdrawalListener`: `@TransactionalEventListener(AFTER_COMMIT)` `UserWithdrawnEvent` → `closeUser(userId, 4003)`.
  - 핸들러 등록: `registry.addHandler(handler, "/api/v1/dm/ws").addInterceptors(interceptor).setAllowedOriginPatterns("*")`. `AuthInterceptor`는 `HandlerMethod`가 아니면 통과하므로 고칠 필요 없음(통합 테스트로 확인).

nginx: `http` 수준에 `map $http_upgrade $connection_upgrade { default upgrade; '' close; }`, `location = /api/v1/dm/ws`에 `proxy_pass $api_upstream`(변수 `set` 포함), `proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection $connection_upgrade; proxy_read_timeout 75s; proxy_send_timeout 75s;`. **location 안에서 `proxy_set_header`를 하나라도 쓰면 server 수준의 것을 물려받지 않으므로** Host·X-Real-IP·X-Forwarded-For·X-Forwarded-Proto 네 줄을 그 안에 다시 쓴다. 접속 기록은 `$uri`라 티켓(쿼리)은 남지 않는다.

- [ ] **Step 1:** 의존성을 넣고 `ctx_execute`로 `./gradlew dependencies --configuration runtimeClasspath | grep -i websocket`로 실제 버전을 본 뒤, Gradle 캐시의 4.1.2용 `spring-websocket` `WebSocketConfigurationSupport`와 `spring-boot-websocket` 자동 설정, Tomcat `WsRemoteEndpointImplBase`의 블로킹 전송 시간 제한 키를 읽어 위 결정(스케줄러 불필요, 자동 설정은 STOMP 전용)이 맞는지 확인한다. 다르면 멈추고 보고.
- [ ] **Step 2:** 단위 테스트 — 티켓: 한 번 쓰면 두 번째는 빈 값, 30초 지나면(`Clock` 고정 후 이동) 빈 값, 6번째 발급 시 첫 티켓 무효. 연결 관리자(가짜 `WebSocketSession`): 6번째 연결이면 첫 연결이 4001로 닫힘, `send`가 한 연결에서 예외를 내도 다른 연결은 받음, `sweep`이 1시간 지난 연결을 4000으로 닫고 나머지에는 `{"type":"ping"}`을 보냄.
- [ ] **Step 3:** 통합 테스트(실제 포트) — 사용자 둘을 만들고 티켓으로 연결 성공, 쓴 티켓 재사용 거절, 엉터리 티켓 거절, 탈퇴(`AccountWithdrawalService` 또는 `UserService.withdraw` 커밋) 뒤 그 사용자 연결이 4003으로 닫히고 다른 사용자 연결은 열려 있음, 티켓 엔드포인트가 비로그인이면 401. `WorkerContextTest`에 `DmSocketRegistry`·`DmSocketHandler` 빈이 없다는 단언 추가.
- [ ] **Step 4:** 테스트 실패 확인 → 구현 → `./gradlew test` 전체 통과.
- [ ] **Step 5:** nginx 수정. docker가 있으면 `docker run --rm -v "$PWD/deploy/nginx/default.conf:/etc/nginx/conf.d/default.conf:ro" --add-host api:127.0.0.1 --add-host web:127.0.0.1 nginx:1.27-alpine nginx -t` 통과(없으면 그렇다고 보고).
- [ ] **Step 6:** 커밋 `Feat(api) : DM WebSocket 연결과 티켓 추가`.

### Task 3: 커밋 뒤 DM 이벤트 보내기 (api)

**Files:**
- Create (`dm.realtime`): `DmEventConfig.java`(`dmEventExecutor` 빈 — `ThreadPoolTaskExecutor` 1/1/큐 2000, 이름 `dm-event-`, 종료 때 5초 대기), `DmEventListener.java`, `DmEventPublisher.java`(받는 사람 계산·내용 만들기), `dto/DmSocketEvent.java`(`record DmSocketEvent(String type, Object data)`), `dto/DmMessageEventData.java`(`roomId, message`), `dto/DmRoomReadEventData.java`(`roomId, userId, lastReadMessageId`), `dto/DmRoomUpdatedEventData.java`(`roomId`)
- Modify: `.claude/skills/api-conventions/SKILL.md`(WebSocket 절: 주소·티켓·봉투·이벤트 표·닫는 코드), `docs/superpowers/specs/2026-11-30-phase3-dm-design.md` 10장 이벤트 표의 `dm.message.updated` 내용을 `{ roomId, message }`로
- Test: `apps/api/src/test/java/com/theclimbingnight/dm/realtime/DmEventPublisherTest.java`(Mockito), `apps/api/src/test/java/com/theclimbingnight/DmSocketIntegrationTest.java`(케이스 추가)

**Interfaces:**
- Consumes: Task 2 `DmSocketRegistry.send`, 기존 이벤트 4종, `DmMessageMapper.toResponses(messages, viewerId)`.
- Produces: `DmEventListener` — 네 이벤트 각각 `@TransactionalEventListener(AFTER_COMMIT)`에서 `dmEventExecutor`로 넘김(거절되면 `log.warn("DM 이벤트 큐가 가득 차 건너뜀 type={}")`). `DmEventPublisher`(`@Component`, 생성자에서 REQUIRES_NEW 읽기 전용 `TransactionTemplate`):
  - `messageCreated(DmMessageCreatedEvent)`: 메시지를 읽고, 받는 사람 = 그 방 **활성** 멤버 중 `visibleFromMessageId < messageId`. 보낸 사람에게는 `toResponses(…, senderId)`(clientMessageId 포함), 나머지에게는 `toResponses(…, 0L)`로 만든 같은 내용. 메시지가 없으면 보내지 않음.
  - `messageUpdated(DmMessageUpdatedEvent)`: 다시 읽은 메시지를 `toResponses(…, 0L)`로, 받는 사람 규칙은 위와 같음. type `dm.message.updated`.
  - `roomRead(DmRoomReadEvent)`: 활성 멤버 전원, type `dm.room.read`.
  - `roomUpdated(DmRoomUpdatedEvent)`: 활성 멤버 ∪ `alsoNotifyUserIds`, type `dm.room.updated`.
  - JSON은 MVC가 쓰는 같은 Jackson 매퍼 빈으로 만든다(설치된 Boot 4.1.2가 Jackson 3 `tools.jackson`인지 2인지 클래스패스에서 확인). `createdAt` 형식이 REST 응답과 같아야 한다.

- [ ] **Step 1:** 단위 테스트 — created: 나간 멤버·초대 전이라 못 보는 멤버(`visibleFrom >= id`) 제외, 보낸 사람 내용에만 `clientMessageId`, 1:1에서 나갔다가 새 메시지로 되살아난 상대는 받음. updated: 지운 메시지가 `status:"DELETED"`·`body:null`로 감(다시 읽은 값). room.updated: 나간 사람(`alsoNotifyUserIds`)도 받음. 실행기가 거절하면 예외 없이 경고만.
- [ ] **Step 2:** 통합 테스트 추가 — 두 사용자 1:1에서 A가 REST로 보내면 B 연결이 `dm.message.created`를 받고 `data.message.id`가 응답 id와 같다. 롤백된 보내기(예: `DM_CANNOT_SEND`)는 아무 이벤트도 없다. A가 지우면 B가 `dm.message.updated`(DELETED)를 받는다. B가 읽으면 A가 `dm.room.read`를 받는다.
- [ ] **Step 3:** 실패 확인 → 구현 → `./gradlew test` 전체 통과.
- [ ] **Step 4:** 커밋 `Feat(api) : DM 이벤트를 WebSocket으로 보내기`.

### Task 4: 새 메시지 푸시와 DM 알림 설정 (api)

**Files:**
- Create: `apps/api/src/main/resources/db/migration/V15__notification_settings_dm.sql`(`ALTER TABLE notification_settings ADD COLUMN dm BOOLEAN NOT NULL DEFAULT TRUE`), `apps/api/src/main/java/com/theclimbingnight/dm/push/DmPushConfig.java`(`dmPushExecutor` 1/1/큐 1000, 이름 `dm-push-`), `dm/push/DmPushListener.java`, `dm/push/DmPushNotifier.java`, `dm/push/DmPushThrottle.java`
- Modify: `push/entity/NotificationSetting.java`(`dm` 필드, `create`·`change`에 추가), `push/dto/NotificationSettingRequest.java`(`Boolean dm` — **선택값**, null이면 지금 값 유지·새 행이면 true. 옛 앱이 dm 없이 보내도 400이 아님), `push/dto/NotificationSettingResponse.java`(`boolean dm`), `push/service/NotificationSettingService.java`, `push/repository/PushTokenRepository.java`(사용자별 토큰 조회), `dm/repository/DmRoomMemberRepository.java`(푸시 받을 사람 조회)
- Test: `dm/push/DmPushNotifierTest.java`, `dm/push/DmPushThrottleTest.java`, `push/service/NotificationSettingServiceTest.java`·`push/controller/NotificationSettingControllerTest.java`(케이스 추가), `dm/repository/DmRoomMemberRepositoryTest.java`(추가)

**Interfaces:**
- Produces:
  - `List<Long> findPushRecipientIds(long roomId, long senderId)` — 활성 멤버, 보낸 사람 아님, `muted = false`, 사용자 ACTIVE, `notification_settings` 행이 없거나 `dm = true`, `user_blocks`에 (받는 사람 → 보낸 사람) 차단 없음.
  - `List<UserPushToken> findTokensOfUsers(Collection<Long> userIds)` — `(userId, token)` 쌍.
  - `DmPushThrottle.allow(long roomId, long userId): boolean` — `Clock` 기준 마지막 허용 뒤 5초가 지났으면 true로 기록. 항목이 1000개를 넘으면 5초 지난 것을 지운다.
  - `DmPushNotifier.messageCreated(DmMessageCreatedEvent)` — 읽기 트랜잭션에서 메시지·방·보낸 사람 닉네임·받는 사람·토큰을 읽고, `SYSTEM`·지운·VISIBLE 아닌 메시지는 끝. 트랜잭션 밖에서 throttle 통과한 사람의 토큰만 모아 `PushSender.send(tokens, title, body, Map.of("type","DM_MESSAGE","roomId",roomId))` 한 번(배치 100은 `PushSender`가 나눔). 문구는 Global Constraints.
  - `DmPushListener` — `AFTER_COMMIT` → `dmPushExecutor`. 큐가 넘치면 DM 푸시만 버리고 경고.

- [ ] **Step 1:** 테스트 — 받는 사람 조회(알림 끈 방·DM 끔·보낸 사람을 차단한 사람·나간 사람·보낸 사람 제외, 설정 행이 없는 사람은 받음), 문구(1:1 51자 글 → 50자+`…`, 단체 이름 없음 → `단체 대화방`·`닉네임: …`), 시스템 메시지는 발송 없음, throttle(같은 방·사람 4.9초 뒤 false, 5초 뒤 true, 다른 방은 true), 알림 설정 `{"newMeetup":true,"newNotice":true}`(dm 없음)이 200이고 dm은 그대로, `{"dm":false,…}` 저장, 응답에 `dm` 포함.
- [ ] **Step 2:** 실패 확인 → 구현 → `./gradlew test` 전체 통과(Flyway 마이그레이션이 H2에서 적용되는지 포함).
- [ ] **Step 3:** 커밋 `Feat(api) : DM 새 메시지 푸시와 알림 설정 추가`.

### Task 5: 앱 연결 관리자 (mobile)

**Files:**
- Create: `apps/mobile/lib/dm-socket.ts`, `apps/mobile/types/api/dm-events.ts`, `apps/mobile/test-utils/fake-websocket.ts`
- Modify: `apps/mobile/lib/dm-api.ts`(`wsTicket(): Promise<DmSocketTicketResponse>` → `POST /dm/ws-tickets`), `apps/mobile/types/api/dm.ts`(`DmSocketTicketResponse { ticket: string; expiresAt: string }`)
- Test: `apps/mobile/lib/__tests__/dm-socket.test.ts`

**Interfaces:**
- Produces (`types/api/dm-events.ts`): `type DmEvent = { type: 'dm.message.created' | 'dm.message.updated'; data: { roomId: number; message: DmMessageResponse } } | { type: 'dm.room.read'; data: { roomId: number; userId: number; lastReadMessageId: number } } | { type: 'dm.room.updated'; data: { roomId: number } }`.
- Produces (`lib/dm-socket.ts`):
  - `type DmSocketStatus = 'idle' | 'connecting' | 'open' | 'waiting'`
  - `createDmSocket(deps: { fetchTicket: () => Promise<{ ticket: string }>; socketUrl: (ticket: string) => string; WebSocketImpl?: typeof WebSocket }): DmSocket`
  - `interface DmSocket { start(): void; stop(): void; status(): DmSocketStatus; epoch(): number; subscribe(listener: () => void): () => void; onEvent(cb: (event: DmEvent) => void): () => void; onOpen(cb: (epoch: number) => void): () => void }`
  - `export const dmSocket = createDmSocket({ fetchTicket: dmApi.wsTicket, socketUrl: (t) => config.apiUrl.replace(/^http/, 'ws') + '/api/v1/dm/ws?ticket=' + encodeURIComponent(t) })`
  - 동작: `start`면 티켓 → 연결. 열리면 `epoch`를 1 늘리고 재연결 단계를 처음으로, `onOpen` 호출. 닫힘·오류·티켓 실패면 `waiting`으로 두고 1→2→4→8→16→30초(상한) 뒤 다시. 받은 것이 60초 동안 없으면 닫고 다시 연결. `{"type":"ping"}`은 생존 확인에만 쓰고 넘기지 않는다. 모르는 type·깨진 JSON은 버린다. `stop`이면 타이머를 모두 지우고 닫고 `idle`(그 뒤 닫힘 이벤트로 다시 연결하지 않음).
  - 테스트용 가짜 `FakeWebSocket`(`instances`, `open()`, `message(json)`, `close(code)`, `sent`, `url`)는 `test-utils`에.

- [ ] **Step 1:** 테스트(jest fake timers) — 티켓을 받아 `ws://…/api/v1/dm/ws?ticket=…`로 연결, 열리면 `status()==='open'`·`epoch()===1`·`onOpen(1)`, 닫히면 1초 뒤·이어서 2·4·8·16·30·30초 간격 재시도, 한 번 열리면 다음 실패는 다시 1초, 티켓 실패도 같은 간격, 60초 무응답이면 닫고 재연결, ping은 `onEvent`로 안 감, 깨진 JSON 무시, `stop` 뒤에는 닫혀도 재연결 없음.
- [ ] **Step 2:** `pnpm test -- dm-socket` 실패 → 구현 → 통과, `pnpm typecheck`.
- [ ] **Step 3:** 커밋 `Feat(mobile) : DM WebSocket 연결 관리 추가`.

### Task 6: 이벤트를 캐시에 반영하고 앱 전체에서 연결 유지 (mobile)

**Files:**
- Create: `apps/mobile/lib/dm-events.ts`, `apps/mobile/hooks/use-dm-realtime.ts`, `apps/mobile/hooks/use-dm-socket-status.ts`
- Modify: `apps/mobile/lib/dm-messages.ts`(`mergeMessages`: 이미 `DELETED`인 메시지는 다른 상태로 되돌리지 않음), `apps/mobile/hooks/use-room-messages.ts`(`RoomMessages`에 `syncedId: number`, `syncedEpoch: number` 추가만; 동작은 Task 7), `apps/mobile/app/_layout.tsx`(`Navigation`에서 `useDmRealtime()`)
- Test: `apps/mobile/lib/__tests__/dm-events.test.ts`, `apps/mobile/lib/__tests__/dm-messages.test.ts`(케이스 추가), `apps/mobile/hooks/__tests__/use-dm-realtime.test.tsx`

**Interfaces:**
- Consumes: Task 5 `dmSocket`, `DmEvent`; 02 `dmKeys`, `mergeMessages`, `RoomMessages`.
- Produces:
  - `applyDmEvent(client: QueryClient, event: DmEvent, ctx: { myId: number; epoch: number; invalidate: (key: QueryKey) => void }): void`
    - created: 그 방 메시지 캐시가 **있을 때만** `mergeMessages`. 캐시의 `syncedEpoch === ctx.epoch`이면 `syncedId = max(syncedId, message.id)`, 아니면 `syncedId`는 그대로. `invalidate(rooms)`, `invalidate(unreadCount)`.
    - updated: 캐시에 **그 id가 있을 때만** 바꿈(없는 옛 메시지를 끼워 넣지 않음), `invalidate(rooms)`.
    - room.read: `userId === myId`면 방 정보 캐시의 `myLastReadMessageId`를 큰 값으로, `invalidate(rooms)`·`invalidate(unreadCount)`. 아니면 방 정보 캐시 `members[]`의 그 사람 `lastReadMessageId`를 큰 값으로(다시 받지 않음).
    - room.updated: `invalidate(room(id))`, `invalidate(rooms)`, `invalidate(unreadCount)`.
  - `useDmRealtime()` — 로그인(USER 이상)이고 `useAppActive()`면 `dmSocket.start()`, 아니면 `stop()`. 이벤트는 `applyDmEvent`로, `invalidate`는 1초 안의 키를 모아 한 번씩 `invalidateQueries`(뒤쪽 타이머). 연결이 열릴 때마다 rooms·unreadCount를 다시 받는다. 로그아웃(세션 바뀜)이면 `stop`.
  - `useDmSocketStatus(): DmSocketStatus` — `useSyncExternalStore(dmSocket.subscribe, dmSocket.status)`.

- [ ] **Step 1:** 테스트 — created가 캐시 없는 방은 안 건드림, 내 보내는 중 말풍선이 같은 `clientMessageId`의 created로 한 번만 남음, epoch가 다르면 `syncedId` 그대로·같으면 올라감, updated가 캐시에 없는 id는 추가 안 함, DELETED 뒤에 늦게 온 VISIBLE 스냅숏이 되돌리지 않음(`mergeMessages`), room.read가 남의 `lastReadMessageId`만 고침, 1초 안 created 5개 → unread-count 요청 한 번, 백그라운드로 가면 소켓이 닫히고 돌아오면 다시 연결.
- [ ] **Step 2:** `pnpm test -- dm-events dm-messages use-dm-realtime` 실패 → 구현 → 통과.
- [ ] **Step 3:** 커밋 `Feat(mobile) : DM 이벤트를 캐시에 반영`.

### Task 7: 방 받기를 이벤트로 바꾸고 임시 조회 정리 (mobile)

**Files:**
- Modify: `apps/mobile/hooks/use-room-messages.ts`, `apps/mobile/hooks/use-dm-polling.ts`, `apps/mobile/app/dm/[id]/index.tsx`, `apps/mobile/app/dm/index.tsx`, `apps/mobile/components/dm/DmInboxButton.tsx`, `apps/mobile/components/dm/MessageMenu.tsx`(`refreshLatestMessages` 호출 삭제 — 신고로 가려지면 updated 이벤트가 옴)
- Create: `apps/mobile/lib/dm-visible-room.ts`
- Test: `apps/mobile/hooks/__tests__/use-room-messages.test.tsx`(3초·15초 테스트를 이 계획 동작으로 교체), `apps/mobile/__tests__/dm-room.test.tsx`·`dm-list.test.tsx`(조회 주기 단언이 있으면 교체)

**Interfaces:**
- Consumes: Task 5 `dmSocket`(`epoch`, `onOpen`, `status`), Task 6 `useDmSocketStatus`, `RoomMessages.syncedId/syncedEpoch`.
- Produces:
  - `useRoomMessages` 반환 모양은 그대로. 내부:
    - 메시지 쿼리는 **캐시가 없을 때만** `enabled`(첫 페이지). 그 뒤 모든 변경은 `setQueryData` 함수형 갱신(이벤트·빈 곳 채우기·이전 쪽·보내기). 그래서 `['dm']` 무효화가 와도 첫 페이지로 덮어쓰지 않는다(02의 queryFn 경쟁 제거). 첫 페이지: `syncedId` = 받은 최대 id, 요청 시작 때 연결이 열려 있었고 끝날 때 같은 epoch면 `syncedEpoch` = 그 epoch, 아니면 0.
    - `catchUp()`: 시작 epoch를 기억하고 `syncedId` 뒤를 `after`로 `nextCursor`가 없을 때까지, 병합, 끝나면 `syncedId` = max(지금까지 받은 것), 연결이 열려 있고 epoch가 그대로면 `syncedEpoch` = 그 epoch. 동시에 두 번 돌지 않음.
    - 부르는 때: 캐시가 이미 있는 방에 들어올 때, `dmSocket.onOpen`(다시 연결·포그라운드 복귀 포함), 포커스·앱 활성이고 **연결이 `open`이 아닌 동안 10초마다**(`DM_FALLBACK_PULL_MS = 10_000`).
    - `refreshLatestMessages`·`DM_PULL_MS`·15초 상태 갱신 삭제.
    - 읽음: 실패가 4xx(`ApiError`, status 400~499)면 그 값을 버리고(`pendingRead`를 `lastRead`로) 다시 보내지 않음. 네트워크·5xx면 2·4·8초 뒤 최대 3번 다시. 그 뒤엔 더 큰 id를 볼 때나 다시 연결될 때 다시 시도. 성공하면 무효화는 Task 6의 `room.read` 이벤트가 하므로 직접 하지 않아도 됨(남겨도 무해 — 테스트로 요청 수만 확인).
  - `useDmPolling(keys, enabled)`: 연결이 `open`이 아닐 때만 `DM_FALLBACK_POLL_MS = 30_000`마다 무효화(`DM_POLL_MS` 이름은 지움). 목록·배지에서 그대로 쓰고, 방 화면의 방 정보 15초 조회는 삭제.
  - `lib/dm-visible-room.ts`: `setVisibleDmRoom(id: number | null)`, `visibleDmRoom(): number | null`. 방 화면이 포커스이고 앱 활성일 때 자기 id로, 벗어나면(같은 id일 때만) null.

- [ ] **Step 1:** 훅 테스트(FakeWebSocket + mockServer + fake timers) — 연결이 열려 있으면 3초·10초가 지나도 `after` 요청 없음, created 이벤트로 메시지 표시, 끊겼다 다시 열리면 `after=<syncedId>`로 요청(끊긴 사이 created가 먼저 와서 더 큰 id가 캐시에 있어도 `syncedId` 기준), `nextCursor` 있으면 이어서, 연결이 안 열린 동안 10초마다 `after`, 보내기 응답이 오기 전에 created(내 `clientMessageId`)가 와도 한 번만·보내기 응답을 잃어도(실패) created가 오면 보낸 상태, `['dm']` 무효화 뒤에도 로컬 보내는 중 말풍선 유지, 읽음 PUT 400이면 다시 안 보냄, 500이면 2초 뒤 다시·3번 뒤 멈춤.
- [ ] **Step 2:** 화면 테스트 갱신 — 방 화면이 15초마다 방 정보를 다시 받지 않음, `room.read` 이벤트로 내 메시지 옆 안 읽은 사람 수가 `2` → `1`, 방 포커스 동안 `visibleDmRoom() === id`.
- [ ] **Step 3:** `pnpm test -- use-room-messages dm-room dm-list dm-message-menu` 실패 확인 → 구현 → 통과, `pnpm lint && pnpm typecheck && pnpm test` 전체 통과.
- [ ] **Step 4:** 커밋 `Feat(mobile) : DM 받기를 WebSocket 이벤트로 교체`.

### Task 8: 앱 푸시 — 경로·보고 있는 방 거르기·알림 설정 "메시지" (mobile)

**Files:**
- Modify: `apps/mobile/lib/push-route.ts`(`DM_MESSAGE` 규칙), `apps/mobile/lib/push.ts`(`setNotificationHandler`가 보고 있는 방이면 띄우지 않음), `apps/mobile/types/api/notification-setting.ts`(`dm: boolean`), `apps/mobile/app/settings/notifications.tsx`(Toggle `메시지`), `apps/mobile/hooks/use-notification-settings.ts`(필요하면)
- Test: `apps/mobile/lib/__tests__/push-route.test.ts`(추가), `apps/mobile/lib/__tests__/push.test.ts`(없으면 생성), `apps/mobile/__tests__/settings-notifications.test.tsx`(있는 파일 이름에 맞춰 추가)

**Interfaces:**
- Consumes: Task 7 `visibleDmRoom()`.
- Produces:
  - push-route: `DM_MESSAGE` → `roomId`가 있으면 `/dm/{roomId}`, 없으면 `/dm`. 키는 `dmKeys.rooms`, `dmKeys.unreadCount`(메시지 캐시는 이벤트·빈 곳 채우기가 맞춘다).
  - `shouldPresentPush(data: unknown): boolean` (`lib/push.ts`에서 export) — `type === 'DM_MESSAGE'`이고 `parseId(roomId) === visibleDmRoom()`이면 false. 처리기는 false면 배너·목록·소리 모두 false.
  - 알림 설정: 세 번째 Toggle `메시지`(문구는 Global Constraints), 저장은 기존처럼 `{ ...saved, dm }`. 아래 안내 문구는 그대로. 등장은 기존 `FadeInItem` index를 이어서.

- [ ] **Step 1:** 디자인 스킬 세 개를 불러 읽고 02 디자인 방향의 "설정 줄 모양"을 확인한다(새 모양을 만들지 않는다).
- [ ] **Step 2:** 테스트 — 경로 `{type:'DM_MESSAGE', roomId: 7}` → `/dm/7`, 잘못된 roomId → `/dm`; 7번 방을 보고 있으면 `shouldPresentPush` false, 8번이면 true, 다른 type이면 true; 설정 화면에 `메시지` 토글, 끄면 `PUT /notification-settings/me` 본문에 `dm:false`와 기존 두 값.
- [ ] **Step 3:** 실패 확인 → 구현 → `pnpm lint && pnpm typecheck && pnpm test` 통과.
- [ ] **Step 4:** 커밋 `Feat(mobile) : DM 푸시 경로와 메시지 알림 설정 추가`.

---

## 기기 확인 (계획 끝, 리뷰·revise-claude-md 뒤 사용자와)

진짜 API로 두 계정 로그인이 되면(소셜 로그인 키가 있으면) 그쪽이 우선이다. 키가 없으면 아래 목 서버 방식으로 한다. 서버 쪽 실시간은 Task 2·3의 실제 포트 통합 테스트가 맡고, 기기 확인은 앱 동작을 본다.

### 규칙 (`CLAUDE.local.md`)

- 켜져 있던 시뮬레이터·에뮬레이터는 쓰지 않는다. 새로 만들고 끝나면 지운다. Metro는 8090, 목 서버는 8091. 끝나면 두 포트가 비었는지 확인.
- 개발 서버를 `CI=1`로 켜지 않는다. iOS 빌드에 `CODE_SIGNING_ALLOWED=NO`를 쓰지 않는다. 환경 파일을 만들거나 읽지 않고 명령줄에 `EXPO_PUBLIC_API_URL=http://localhost:8091 pnpm start --port 8090`처럼 준다.
- iOS 빌드 중엔 Android 에뮬레이터를 켜지 않는다. 새 AVD가 adb에 안 잡히면 멈추고 알린다. Android는 `-gpu host -memory 4096`, `adb reverse tcp:8090 tcp:8090` · `adb reverse tcp:8091 tcp:8091`(그러면 Android도 `localhost:8091`로 같은 Metro를 쓴다).
- 네이티브 변경이 없으면(이 계획은 없음) 기존 Debug 빌드를 다시 설치해 써도 된다. 빌드가 없으면 `pnpm expo run:ios` / `run:android`.

### 목 서버 (스크래치패드에 새로 만든다, 저장소에 넣지 않음)

- `server.js` 하나, Node 내장 `http` + `require('<저장소>/apps/mobile/node_modules/ws')`의 `WebSocketServer`(`noServer`, `upgrade`에서 `/api/v1/dm/ws`만 받음). 응답은 `{ success: true, data }` 래퍼.
- 사용자: 1 `별이`(MEMBER), 2 `클라이밍왕`, 3 `홀드요정`, 4 `벽돌`. 인증은 `Authorization: Bearer token-<id>`로 사용자를 고른다.
- 데이터: 1:1 방 101(1↔2, 메시지 45개), 단체방 102(1·2·3·4, 이름 `주말 볼더링 모임`), 게시글 1개와 댓글 몇 개(댓글 입력 키보드 확인용).
- 엔드포인트: 앱이 로그인 뒤 부르는 것(`/users/me`, 홈·피드·공지 빈 목록, `/notification-settings/me` GET·PUT(dm 포함), `/push-tokens` 204, 차단 목록), DM 전부(`rooms`·`room`·`messages`(cursor·after, 20/100개)·보내기·지우기·읽음·`unread-count`·`ws-tickets`), 게시글 상세·댓글.
- 실시간: 티켓은 30초 일회용. 보내기·지우기·읽음은 Task 3과 같은 이벤트를 방 멤버 연결 모두에 보낸다(보낸 사람에게만 `clientMessageId`). 25초마다 `{"type":"ping"}`.
- 조종 엔드포인트: `POST /__mock/say {roomId, userId, body}`(다른 사람이 보냄), `POST /__mock/status {messageId, status}`(가림·복원 → updated 이벤트), `POST /__mock/drop {userId}`(그 사용자 연결을 끊음), `POST /__mock/mute-events {on}`(켜 두면 이벤트를 버림 → 빈 곳 채우기 확인), `POST /__mock/ping {on}`(ping 멈춤 → 60초 무응답 재연결 확인), `GET /__mock/requests`(요청 기록: 시각·메서드·경로·사용자).
- 로그인: Metro CDP로 앱 JS에서 `sessionStore.signIn`을 부른다. `node cdp.js '<식>' <기기 이름 일부>` — `http://localhost:8090/json/list`에서 대상을 고르고(`title`/`description`에 기기 이름), `ws` 모듈로 `Runtime.evaluate`. 식: `__r.getModules()`에서 `verboseName`이 `lib/session-store.ts`로 끝나는 모듈을 찾아 `sessionStore.signIn({accessToken:'token-1', accessTokenExpiresAt:'2099-01-01T00:00:00Z', refreshToken:'r', user:{id:1, nickname:'별이', role:'MEMBER'}})`. 화면 이동은 같은 방식으로 `expo-router/build/imperative-api.js`의 `router.push('/dm/101')`. 개발 도구 톱니가 홈의 메시지 버튼을 가리면 이 방식으로 연다.
- 푸시: 목 서버는 실제 푸시를 보내지 않는다. iOS 시뮬레이터는 `xcrun simctl push <udid> <번들 id> <파일>`로 `{"aps":{"alert":{"title":"클라이밍왕","body":"안녕"}},"body":{"type":"DM_MESSAGE","roomId":101}}`을 넣어 본다(Expo가 data를 어디서 읽는지 설치된 expo-notifications 소스로 확인). Android는 거르기 단위 테스트로 갈음하고 그렇다고 보고한다.
- 기기 확인용 영상이 필요하면 무음 트랙(`-f lavfi -i anullsrc=r=48000:cl=stereo`)·기기 볼륨 0.

### 확인 항목 (두 기기: 새 iOS 시뮬레이터 = 사용자 1, 새 Android 에뮬레이터 = 사용자 2. iOS 빌드가 끝난 뒤 Android를 켠다)

1. 1:1·단체방에서 서로 보낸 메시지가 1초 안에 상대 화면에 보인다(요청 기록에 `after` 주기 조회가 없음).
2. 상대가 읽으면 내 메시지 옆 숫자가 바로 줄어든다. 목록·배지 숫자가 따라 바뀐다.
3. 지우기·가림·복원(`/__mock/status`)이 열린 방에 바로 반영된다(최신 20개 밖, 위로 올려 둔 옛 메시지 포함).
4. `/__mock/drop` 뒤 1초쯤 뒤 다시 연결되고, 끊긴 사이 `/__mock/say`로 보낸 메시지가 빠짐없이 한 번씩 보인다. `mute-events`로 이벤트를 버린 뒤 다시 연결해도 같다.
5. 비행기 모드(또는 목 서버 잠깐 끔) 동안 재연결 간격이 1·2·4…30초로 늘고, 그동안 방은 10초마다 `after`를 부른다. 돌아오면 정상.
6. 앱을 백그라운드로 보내면 연결이 닫히고(요청 기록), 돌아오면 다시 열리며 빈 곳을 채운다.
7. `ping` 멈춤 뒤 60초쯤 지나 앱이 스스로 다시 연결한다.
8. iOS: 101번 방을 보는 중 `simctl push`(roomId 101) → 배너 없음, 102번 방이나 목록에서 → 배너 있음, 눌러서 101번 방으로 감.
9. 알림 설정의 `메시지` 토글이 저장되고 다시 열어도 유지된다. 밝은·어두운 모드 모두.
10. 02에서 넘어온 것: 게시글 댓글 입력의 Android 키보드 여백(버튼·입력칸이 키보드 바로 위, 이중 여백 없음, 키보드를 내리면 원래 여백).

결과는 항목별 PASS/FAIL과 근거(스크린샷 경로·요청 기록 시각)로 보고한다. 버그가 나오면 재현 단계와 증거만 적고 고치지 않는다(고치는 건 사용자 확인 뒤).

## 끝난 뒤

- 메모리 `plan4-carry-forward.md`의 DM 03 항목을 정리하고, 남는 것(진짜 API 두 계정·실기기 푸시·배포 뒤 Cloudflare WebSocket·nginx 75초·메모리 실측)을 넣는다.
