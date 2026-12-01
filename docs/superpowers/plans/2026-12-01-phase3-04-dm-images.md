# DM 사진 메시지 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** DM에서 앨범 사진을 최대 10장 골라 장마다 메시지 하나로 보낸다. 결과물은 비공개 버킷에 두고, 방 멤버에게만 1시간짜리 presigned GET으로 보여 준다.

**Architecture:** 프로필 사진과 같은 길(presigned PUT → `complete` → `media_jobs` PROCESS → 워커 변환)을 쓰되, 워커는 `dm_media`를 READY로 바꾸기만 한다. 메시지는 api의 **DM 사진 게시기**(`@Scheduled` 2초)가 `DmMessageWriter.append`로 넣는다. 그래서 순서 보장·실시간 이벤트·푸시가 글 메시지와 같은 길을 탄다. 워커가 FAILED로 끝낸 사진의 `dm.image.failed`도 게시기가 보낸다(워커는 WebSocket에 닿지 않는다). 앱은 보내는 동안 내 화면에만 흐린 임시 말풍선을 두고, 서버 메시지가 같은 `clientMessageId`로 오면 바꾼다.

**Tech Stack:** Spring Boot 4.1.2 / Java 17 / JPA / Flyway(V16) / AWS SDK v2 S3(R2) · ffmpeg(워커) · Expo SDK 58 / RN 0.88 · expo-image 58 · expo-image-picker 58 · expo-image-manipulator 58 · Skia 2.14(`writeSrgbJpeg`) · expo-file-system `createUploadTask` · TanStack Query 5 · jest-expo

**Spec:** `docs/superpowers/specs/2026-11-30-phase3-dm-design.md` 9장이 본체. 5·8·10·12·13·14·15·16·17·18장. 앞 계획 `2026-11-30-phase3-01-dm-api.md`, `2026-11-30-phase3-02-dm-app.md`, `2026-12-01-phase3-03-dm-realtime.md`, 디자인 방향 `2026-11-30-phase3-02-dm-app-design.md`.

## 이 계획에서 정한 것 (설계와 다르거나 설계가 비워 둔 것)

| 항목 | 결정 | 이유 |
|---|---|---|
| 테이블 | `V16__dm_media.sql`. 설계 9장 열에 `failure_notified BOOLEAN NOT NULL DEFAULT FALSE` 추가. UNIQUE(`uploader_id`, `client_message_id`), INDEX(`status`), INDEX(`uploader_id`, `created_at`), FK room·uploader | 실패 알림을 한 번만 보내려고. 하루 200장 세기용 인덱스 |
| R2 키 | 업로드 `uploads/{hex}.jpg`, 결과 `dm/{hex}/l.webp`(긴 변 1080)·`dm/{hex}/s.webp`(480). 모두 `media-incoming`(비공개). 결과물은 `Cache-Control: private, max-age=31536000, immutable` | 설계 9장. 키는 시작할 때 정해 행에 둔다(재시도가 같은 키에 다시 씀) |
| NAS 원본 | `dm/yyyy/MM/{id}.jpg` (`OriginalStore.saveDm`) | 게시물·프로필과 폴더를 나눠 정리 작업이 서로 안 건드림 |
| 사진 주소 | `DmMessageResponse.image`(`DmImageResponse`)에 presigned GET 1시간. 응답을 만들 때마다 새로 서명(네트워크 없음, 로컬 HMAC). 운영진 응답 `DmAdminMessageResponse.image`는 5분. R2가 꺼져 있으면(`MediaProperties.enabled()==false`) `image: null` | 설계 9장 |
| 주소를 내주는 조건 | 메시지가 `IMAGE`·VISIBLE·지우지 않음이고 사진이 READY일 때만. 그 밖(숨김·확인 중·삭제)은 `image: null`. 운영진은 사진이 REMOVED가 아니면 항상 | 설계 9·13장 |
| 주소 만료 | 앱이 이미지를 못 불러오면(`onError`) `GET /api/v1/dm/images/{mediaId}`로 한 번 새 주소를 받는다 | 설계 19장이 맡긴 것. 메시지 하나만 다시 받는 경로가 따로 없다 |
| 상태 조회 API | `GET /api/v1/dm/images/{mediaId}` → `{ mediaId, status, messageId, image }`. 올린 사람은 언제나 상태를 본다. 다른 멤버는 메시지가 있고 자기에게 보이며 VISIBLE일 때만, 아니면 404 | 앱이 끊긴 동안 `dm.image.failed`를 놓쳐도 "처리 중"에 멈추지 않게(Review Focus 5), 주소 다시 받기와 겸함 |
| `dm.image.failed` 보내는 때 | 워커 최종 실패(FAILED) **그리고** 게시기가 버린 경우(나감·1:1 차단·상대 탈퇴·보낸 사람 비활성). 받는 사람은 올린 사람 | 게시기가 버리면 앱 말풍선이 멈춘다. 다시 보내면 시작 단계에서 `DM_CANNOT_SEND` 등 원래 이유가 보인다 |
| 같은 `clientMessageId`로 다시 시작 | 같은 방이면 있는 행을 돌려준다(UPLOADING이면 같은 키로 새 PUT 주소, 아니면 주소 없음). 다른 방이면 `COMMON_VALIDATION_FAILED`. 이미 같은 값의 **글** 메시지가 있어도 `COMMON_VALIDATION_FAILED` | 01의 글 보내기와 같은 규칙. 게시기 INSERT가 UNIQUE에 걸리지 않게 |
| 앱 "다시 보내기" | 새 `clientMessageId`로 처음부터(준비한 파일이 남아 있으면 그것을 다시 씀) | FAILED·REMOVED 행은 되살리지 않는다 |
| 보내기 제한 | 시작(`POST …/images`) 한 번 = 10초 30개 제한기 한 번. 하루 = 지난 24시간 동안 내가 만든 `dm_media` 행이 200개 이상이면 `DM_RATE_LIMITED` | 설계 8장. 다시 시작(같은 clientMessageId)은 세지 않는다 |
| 지울 때 사진 정리 | 내 사진 메시지를 지우면, 그 메시지에 OPEN 신고가 없고 상태가 HIDDEN이 아니면 사진을 REMOVED + `DELETE_MEDIA` + 30일 뒤 `PURGE_ORIGINAL`. 아니면 남긴다. 운영진이 RESTORE·DISMISS로 닫을 때 지운 메시지면 그때 정리. HIDE(확정)는 남긴다 | 설계 8·13장 |
| 게시기 | `DmImagePoster`(`dm/service`, `@Scheduled(fixedDelay = 2000)`). 한 번에 READY 50개·FAILED 50개, 사진마다 별도 트랜잭션. 새 실행기·스레드 없음(Boot 기본 스케줄러, 워커 프로필은 `app.scheduling.enabled=false`라 안 돎) | NAS 메모리. 다른 `@Scheduled`와 한 스레드를 나눠 쓰므로 한 번은 짧아야 한다 |
| 오래된 업로드 정리 | `DmMediaCleanupJob` 매시 25분, 24시간 넘은 UPLOADING 행 삭제(잠그고 다시 확인) | 설계 9장 6. 프로필 정리와 같은 방식 |
| 잠금 순서 | 게시기: 사용자(공유, 보낸 사람·1:1 상대 id 오름차순) → 방 → `dm_media`. 탈퇴: 사용자 → 방(id 오름차순) → `dm_media`. 워커: `dm_media`만. 지우기·운영진: 메시지 → `dm_media` | 기존 순서(users → 방 → 자식)에 `dm_media`를 방 뒤에 둔다 |
| 앱 업로드 | 모듈 큐(`lib/dm-image-sender.ts`)가 한 장씩 차례로: 준비 → 시작 → PUT(진행률) → complete. 방 화면을 떠나도 계속한다 | 10장을 동시에 Skia로 처리하면 메모리가 위험 |
| 앱 종료 뒤 | 임시 말풍선은 메모리 캐시에만 있어 사라진다. 처리 중이던 사진은 게시되면 그대로 나타난다 | 02의 보내는 중 글과 같은 한계. 기기 확인 뒤 보고 |
| 새 환경변수·컨테이너·실행기 | 없음 | 비공개 버킷·키는 기존 `R2_MEDIA_INCOMING_BUCKET`. 생기면 CLAUDE.md 다섯 곳 규칙과 `mem_limit` |

## Global Constraints

- `.claude/rules/api.md`·`mobile.md`·`testing.md` 전부. 특히 잠금 순서, `Clock`·`SecureRandom` 빈 주입, Service 클래스 `@Transactional(readOnly = true)`(`ServiceTransactionConventionTest`), 생성자 주입, DTO는 record, 앱은 `apiFetch`·`useTheme`·phosphor 개별 import·`QueryState`·`any` 금지.
- 값:
  - 업로드: `contentType`은 `image/jpeg`만, `byteSize` 1~15,728,640(앱 `MAX_PHOTO_BYTES`와 같음), presigned PUT 15분.
  - 결과: WebP 긴 변 1080·480, 메타데이터 제거(`ImageTranscoder.transcode` 그대로).
  - 주소: presigned GET 사용자 1시간·운영진 5분. 앱 `cacheKey` = `dm-<mediaId>-large` / `dm-<mediaId>-small`.
  - 제한: 10초 30개(기존 `DmRateLimiter`), 24시간 200장. 한 번에 고르기 10장. 앱은 긴 변 2048px JPEG(0.85, 15MB 넘으면 0.7), `writeSrgbJpeg`로 sRGB 값.
  - 게시기 2초, 한 번 50개씩. 정리: 지운 사진 원본 30일(`MediaJobScheduler.ORIGINAL_RETENTION`), UPLOADING 24시간.
- 경로: `POST /api/v1/dm/rooms/{id}/images`(201), `POST /api/v1/dm/images/{mediaId}/complete`(200), `GET /api/v1/dm/images/{mediaId}`(200). 모두 `@RequireRole(Role.USER)`. 방 활성 멤버·올린 사람이 아니면 404.
- 에러 코드 추가: `DM_IMAGE_UPLOAD_INCOMPLETE`(409, "사진이 아직 올라가지 않았어요. 다시 올려 주세요."). R2가 꺼져 있으면 기존 `MEDIA_UNAVAILABLE`.
- 이벤트: `{"type":"dm.image.failed","data":{"roomId","mediaId","clientMessageId"}}`, 올린 사람의 연결에만.
- 문구(그대로):
  - 목록 미리보기·푸시 본문: `사진을 보냈어요` (푸시는 이미 구현됨, 미리보기는 지금 `사진` → 바꿈)
  - 처리 중 말풍선 접근성: `사진 보내는 중`. 실패: `사진을 보내지 못했어요` + 메뉴 `다시 보내기` · `삭제`
  - 사진을 못 불러옴: `사진을 불러오지 못했어요`
  - 입력창 사진 버튼 접근성: `사진 보내기`. 전체 화면 닫기: `닫기`
  - 준비·업로드 오류는 기존 `PhotoError` 문구, 서버 오류는 `errorMessage(error)` 그대로.
- api 테스트·빌드: Bash `./gradlew`를 먼저 시도하고 막히면 `ctx_execute`(shell). 결과는 `apps/api/build/test-results/test/*.xml`로 센다.
- 커밋: `.gitmessage.txt`를 먼저 읽는다. `Type(scope) : 제목`(50자 이내), 끝에 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`(서브에이전트에게도 이 이름 그대로 쓰라고 지시). 커밋 전 바뀐 앱의 lint·test 통과.
- 화면 작업(Task 9)은 frontend-design, ui-ux-pro-max:design, taste-skill:redesign-skill을 먼저 불러 읽고 02 디자인 방향 문서의 토큰·스타일을 그대로 따른다(새 색·글꼴·모양 체계 없음, Reanimated `transform`·`opacity`만, `useReducedMotion`이면 끝 상태).
- 모르는 라이브러리 API(expo-image `cacheKey`·`placeholder`·`blurRadius`, gesture-handler 3.3 `Gesture.Pinch`, AWS SDK `presignGetObject`)는 설치된 `node_modules`·Gradle 캐시의 타입·소스를 읽고 쓴다.

## Review Focus

1. **사진이 처리되는 동안 보낸 사람이 방을 나가거나, 1:1에서 차단이 생기거나, 보낸 사람·상대가 탈퇴하면** 메시지가 생기지 않고 사진은 REMOVED + 정리 작업, 보낸 사람에게 `dm.image.failed`가 간다. 나가기·탈퇴가 게시기와 동시에 돌아도 둘 중 하나의 순서로만 끝난다 → Task 5 경합 테스트.
2. **게시기가 같은 사진을 두 번 게시하지 않는다**(두 스레드가 같은 READY 행을 잡아도 메시지 하나). 앱에서는 임시 말풍선이 서버 메시지 하나로 한 번만 바뀐다 → Task 5 테스트, Task 8 테스트.
3. **사진 주소가 새지 않는다**: 숨김·확인 중·삭제 메시지, 초대 전·나간 사람, 다른 방 사람에게는 목록 미리보기·`after`·이벤트·상태 조회 어디서도 `image`가 없다 → Task 2·3 테스트.
4. **신고가 걸린 사진을 보낸 사람이 지워도** 운영진은 5분 주소로 본다. 확정 숨김 뒤 지운 사진도 남는다. 기각·복원으로 닫힐 때 지운 사진이면 그때 정리된다 → Task 6 테스트.
5. **연결이 끊긴 사이 `dm.image.failed`를 놓쳐도** 방에 들어오거나 다시 연결되면 상태 조회로 실패 말풍선이 되고, 게시된 사진은 빈 곳 채우기로 임시 말풍선을 대신한다 → Task 8 테스트.

---

### Task 1: 스키마·엔티티·비공개 저장소 (api)

**Files:**
- Create: `apps/api/src/main/resources/db/migration/V16__dm_media.sql`, `apps/api/src/main/java/com/theclimbingnight/dm/entity/{DmMedia,DmMediaStatus}.java`, `.../dm/repository/DmMediaRepository.java`
- Modify: `.../media/job/MediaTargetType.java`(`DM_MEDIA`), `.../media/storage/{MediaStorage,R2MediaStorage,DisabledMediaStorage}.java`, `MediaStorage`를 구현한 테스트 가짜(`grep -rl 'implements MediaStorage' apps/api/src/test`), `.../media/worker/OriginalStore.java`, `.../media/job/MediaJobScheduler.java`, `.../dm/entity/DmMessage.java`, `.../common/ErrorCode.java`
- Test: `.../dm/entity/DmMediaTest.java`, `.../dm/repository/DmMediaRepositoryTest.java`, `.../media/storage/R2MediaStorageTest.java`(있으면 추가, 없으면 생성), `.../media/worker/OriginalStoreTest.java`(추가), `.../media/job/MediaJobSchedulerTest.java`(추가)

**Interfaces:**
- Produces:
  - `DmMedia`: `static DmMedia start(long roomId, long uploaderId, String clientMessageId, String uploadKey, String largeKey, String smallKey, long byteSize)`(UPLOADING), `markProcessing()`, `markReady(int width, int height)`, `markFailed()`, `markRemoved()`, `markFailureNotified()`, `attachMessage(long messageId)`, `recordOriginal(String)`, `clearOriginal()`, getters. `DmMediaStatus { UPLOADING, PROCESSING, READY, FAILED, REMOVED }`.
  - `DmMediaRepository`: `findByIdForUpdate(long)`(`PESSIMISTIC_WRITE`), `findByUploaderIdAndClientMessageId(long, String)`, `long countByUploaderIdAndCreatedAtAfter(long, Instant)`, `List<Long> findReadyUnpostedIds(Pageable)`(READY·`messageId` null, id 오름차순), `List<Long> findFailedUnnotifiedIds(Pageable)`, `List<Long> findIdsByStatusCreatedBefore(DmMediaStatus, Instant)`, `List<DmMedia> findAllByUploaderIdAndStatusIn(long, Collection<DmMediaStatus>)`, `Optional<DmMedia> findByMessageId(long)`.
  - `MediaStorage`: `void putPrivate(String key, Path file, String contentType)`(비공개 버킷, `Cache-Control: private, max-age=31536000, immutable`), `void deletePrivate(String key)`, `URI presignPrivateGet(String key, Duration ttl)`. `DisabledMediaStorage`는 셋 다 `MEDIA_UNAVAILABLE`.
  - `OriginalStore.saveDm(long dmMediaId, InputStream in, Instant now): String` → `dm/yyyy/MM/{id}.jpg`.
  - `MediaJobScheduler.enqueueDmProcess(DmMedia)`(MAIN 줄), `onDmMediaDropped(DmMedia)`(DM_MEDIA의 대기 중 PROCESS 취소 + `DELETE_MEDIA` 지금 + `PURGE_ORIGINAL` 30일 뒤). 상태는 호출한 쪽이 바꾼다.
  - `DmMessage.image(long roomId, long senderId, long mediaId, String clientMessageId)`(type IMAGE, body null, VISIBLE).
  - `ErrorCode.DM_IMAGE_UPLOAD_INCOMPLETE`.

- [ ] **Step 1: 실패하는 테스트 작성**
  - `DmMediaTest`: `start`가 UPLOADING·`failureNotified=false`·`messageId=null`; `markReady(1080, 720)`이 크기를 기록.
  - `DmMediaRepositoryTest`(`@DataJpaTest`, 기존 저장소 테스트와 같은 Import): `client_message_id_unique_per_uploader`(같은 올린 사람·같은 값 → `DataIntegrityViolationException`, 다른 사람은 저장), `ready_unposted_only`(READY+message 있음·PROCESSING은 빠짐), `failed_unnotified_only`, `count_last_24h`(`Clock` 기준 24시간 밖 행은 안 셈).
  - `R2MediaStorageTest`(S3Client·S3Presigner Mockito): `putPrivate`가 incoming 버킷·`private, max-age=31536000, immutable`; `presignPrivateGet`이 incoming 버킷·주어진 키·ttl로 서명.
  - `OriginalStoreTest`: `saveDm(7, …, 2026-12-01T00:00Z)` → `dm/2026/12/7.jpg`(KST 달).
  - `MediaJobSchedulerTest`: `onDmMediaDropped`가 `DELETE_MEDIA`(now)·`PURGE_ORIGINAL`(now+30일)·target `DM_MEDIA`를 만들고 대기 중 PROCESS를 취소.
- [ ] **Step 2: 실패 확인.** `./gradlew test --tests '*DmMedia*' --tests '*R2MediaStorageTest' --tests '*OriginalStoreTest' --tests '*MediaJobSchedulerTest'` → 컴파일 실패.
- [ ] **Step 3: 구현.** 마이그레이션은 V13과 같은 엔진·문자셋, `media_target_type`이 문자열 열(16자)이라 `DM_MEDIA`에 마이그레이션 불필요. `large_key`·`small_key`·`upload_key` VARCHAR(128), `original_path` VARCHAR(255), `client_message_id` CHAR(36).
- [ ] **Step 4: 통과 확인.** `./gradlew test` 전체 PASS(Flyway V16이 테스트 DB에 적용되는지 포함).
- [ ] **Step 5: 커밋** `Feat(api) : DM 사진 테이블과 비공개 저장소 추가`.

### Task 2: 메시지 응답에 사진 주소 담기 (api)

**Files:**
- Create: `.../dm/dto/DmImageResponse.java`, `.../dm/service/DmImageUrls.java`
- Modify: `.../dm/dto/DmMessageResponse.java`(끝에 `DmImageResponse image`), `.../dm/dto/DmAdminMessageResponse.java`(끝에 `DmImageResponse image`), `.../dm/service/DmMessageMapper.java`, 생성자를 부르는 테스트들
- Test: `.../dm/service/DmMessageMapperTest.java`(추가), `.../dm/service/DmImageUrlsTest.java`

**Interfaces:**
- Consumes: Task 1 `DmMediaRepository`, `MediaStorage.presignPrivateGet`, `MediaProperties.enabled()`.
- Produces:
  - `record DmImageResponse(long mediaId, int width, int height, String largeUrl, String smallUrl, OffsetDateTime urlExpiresAt)`.
  - `DmImageUrls`(`@Component`): `Optional<DmImageResponse> of(DmMedia media, Duration ttl)` — R2가 꺼져 있으면 빈 값. `static final Duration MEMBER_TTL = 1시간`, `ADMIN_TTL = 5분`. 만료 시각은 `Clock` 기준.
  - `DmMessageMapper.toResponses`: 목록의 `mediaId`를 모아 `findAllById` **한 번**. `image`는 IMAGE·VISIBLE·지우지 않음·사진 READY일 때만. `toAdminResponses`: 사진이 REMOVED가 아니면 5분 주소.

- [ ] **Step 1: 테스트** — 매퍼: VISIBLE IMAGE → `image.largeUrl`·`smallUrl` 있음·크기 그대로·`urlExpiresAt` = 지금+1시간; HIDDEN_PENDING·HIDDEN·삭제 → `image` null·`body` null; 사진이 PROCESSING(있을 수 없지만) → null; 메시지 20개에 사진 5장이어도 `DmMediaRepository.findAllById` 한 번(`verify`); R2 꺼짐 → null; 운영진: 삭제·HIDDEN이어도 5분 주소, REMOVED면 null; TEXT 메시지는 `image` null.
- [ ] **Step 2:** `./gradlew test --tests '*DmMessageMapperTest' --tests '*DmImageUrlsTest'` 실패 → 구현 → `./gradlew test` 전체 PASS(DTO 생성자 바뀐 곳 모두).
- [ ] **Step 3: 커밋** `Feat(api) : DM 메시지 응답에 사진 주소 추가`.

### Task 3: 사진 올리기 시작·완료·상태 API (api)

**Files:**
- Create: `.../dm/controller/DmImageController.java`, `.../dm/service/DmImageService.java`, `.../dm/service/DmMediaCleanupJob.java`, `.../dm/dto/{DmImageStartRequest,DmImageUploadResponse,DmImageStatusResponse}.java`
- Modify: `.claude/skills/api-conventions/SKILL.md`(DM 사진 경로 3개, `DM_IMAGE_UPLOAD_INCOMPLETE`, `dm.image.failed`), 설계 문서 16장 표(`GET /api/v1/dm/images/{mediaId}` 줄 추가)·10장 이벤트 표(`dm.image.failed` 보내는 때에 "게시기가 버렸을 때"를 더함)
- Test: `.../dm/service/DmImageServiceTest.java`(통합, 기존 DM 서비스 테스트와 같은 방식), `.../dm/controller/DmImageControllerTest.java`, `.../dm/service/DmMediaCleanupJobTest.java`

**Interfaces:**
- Consumes: Task 1 전부, `DmAccess`, `DmRateLimiter`, `UserBlockRepository.existsBetween`, `DmMessageRepository.findBySenderIdAndClientMessageId`, Task 2 `DmImageUrls`.
- Produces:
  - `DmImageStartRequest(@NotNull @Pattern(UUID) String clientMessageId, @NotNull @Pattern("image/jpeg") String contentType, @Min(1) @Max(15_728_640) long byteSize)`.
  - `DmImageUploadResponse(long mediaId, String status, String url, Map<String,String> headers, OffsetDateTime expiresAt)` — UPLOADING일 때만 url·headers·expiresAt, 아니면 null.
  - `DmImageStatusResponse(long mediaId, String status, Long messageId, DmImageResponse image)`.
  - `DmImageService.start(long me, long roomId, DmImageStartRequest): DmImageUploadResponse` — 순서: (1) 같은 `clientMessageId` 사진 행이 있으면 같은 방이면 돌려줌(UPLOADING이면 같은 키로 새 PUT 서명)·다른 방이면 `COMMON_VALIDATION_FAILED`, 같은 값의 글 메시지가 있으면 `COMMON_VALIDATION_FAILED`. (2) `rateLimiter.acquire(me)`, 24시간 200장 확인. (3) 글 보내기와 같은 잠금(사용자 공유 → 방)으로 활성 멤버·1:1 상대 도달 가능(`DM_CANNOT_SEND`) 확인. (4) 행 저장, `presignUpload(uploadKey, "image/jpeg", byteSize, 15분)`.
  - `complete(long me, long mediaId): DmImageStatusResponse` — 사진 행 잠금, 올린 사람 아니면 404, 방 활성 멤버 아니면 404. UPLOADING이 아니면 상태만. HEAD 크기가 다르거나 없으면 `DM_IMAGE_UPLOAD_INCOMPLETE`. 맞으면 PROCESSING + `enqueueDmProcess`.
  - `status(long me, long mediaId): DmImageStatusResponse` — 올린 사람이면 언제나(`image`는 아래 조건일 때만). 아니면 메시지가 있고, 내가 그 방 활성 멤버이고 `visibleFrom < messageId`이고, 메시지가 VISIBLE·지우지 않음일 때만, 아니면 404. `image`는 Task 2와 같은 조건.
  - `DmMediaCleanupJob.run()`(`@Scheduled(cron = "0 25 * * * *", zone = "Asia/Seoul")`) — `ProfileImageCleanupJob`과 같은 방식.

- [ ] **Step 1: 테스트**
  - 서비스: 시작 → UPLOADING·url 있음; 같은 `clientMessageId` 다시 → 같은 `mediaId`·제한기 안 거침(30개 찬 뒤에도 성공); 다른 방에 같은 값 → 400; 같은 값의 글 메시지가 있으면 400; 200장 찬 뒤 → 429(24시간 지나면 다시 됨, `Clock` 이동); 나간 방 → 404; 1:1 차단·상대 탈퇴 → 403 `DM_CANNOT_SEND`; 단체방에서 내가 차단한 사람이 있어도 성공; complete 크기 불일치 → 409; complete 성공 → PROCESSING·`media_jobs`에 `PROCESS/DM_MEDIA/MAIN` 한 줄; complete 두 번 → 두 번째는 상태만(작업 한 줄 그대로); 남의 사진 complete → 404; status: 올린 사람은 PROCESSING을 봄, 다른 멤버는 메시지 전이면 404, 게시 뒤 VISIBLE이면 `image` 있음, 숨김이면 404, 초대 전 메시지면 404.
  - 컨트롤러: `contentType` `image/png` → 400, `byteSize` 15,728,641 → 400, 비로그인 401, 시작 201.
  - 정리 작업: 25시간 된 UPLOADING 삭제, PROCESSING·23시간 된 UPLOADING은 남김.
- [ ] **Step 2:** `./gradlew test --tests '*DmImage*' --tests '*DmMediaCleanupJobTest'` 실패 → 구현 → `./gradlew test` 전체 PASS.
- [ ] **Step 3: 커밋** `Feat(api) : DM 사진 올리기 API 추가`.

### Task 4: 워커 — DM 사진 변환·삭제·원본 정리 (api worker·deploy)

**Files:**
- Create: `.../media/worker/{DmProcessJobHandler,DmDeleteMediaJobHandler,DmPurgeOriginalJobHandler}.java`
- Modify: `.../media/worker/WorkerConfig.java`(빈 세 개, `MediaJobProcessor`에 `DmMediaRepository`), `.../media/worker/MediaJobProcessor.java`(DM_MEDIA PROCESS 최종 실패), `deploy/README.md`(R2 설정 줄에 "`dm/` 접두사에는 수명 주기 규칙을 걸지 않는다(DM 사진 변환본)", 배포 뒤 확인 목록에 DM 사진 한 장 보내 `dm/` 객체·NAS `dm/` 원본 확인), `docs/architecture.md`(미디어 절에 DM 사진: 비공개 버킷 `dm/`·presigned GET 한 줄)
- Test: `.../media/worker/DmProcessJobHandlerTest.java`, `DmDeleteMediaJobHandlerTest.java`, `DmPurgeOriginalJobHandlerTest.java`, `MediaJobProcessorTest.java`(추가), `WorkerContextTest.java`(처리기 빈 단언 추가)

**Interfaces:**
- Consumes: Task 1 전부, 기존 `ImageTranscoder.transcode`(`TranscodedImage(display, thumb, width, height)`), `OriginalStore`, `ProcessJobHandler.WEBP`·`deleteRecursively`·`deletePublicQuietly`와 같은 방식의 비공개 삭제.
- Produces:
  - `DmProcessJobHandler`(PROCESS/DM_MEDIA): `ProfileProcessJobHandler`와 같은 뼈대. 행이 READY면 업로드만 지우고 끝, PROCESSING 아니면 끝. 업로드 → 작업 폴더 → NAS 원본(`saveDm`, 이미 경로가 있으면 `saveAt`) → 원본 경로 기록(행 잠금) → `transcode` → `putPrivate(largeKey/smallKey, image/webp)` → 행 잠금 뒤 아직 PROCESSING이면 `markReady(width, height)`, 아니면 STALE로 방금 올린 두 개를 직접 지움 → READY면 업로드 삭제. 업로드 중 예외면 두 키를 지우고 다시 던짐. **메시지는 만들지 않는다.**
  - `DmDeleteMediaJobHandler`(DELETE_MEDIA/DM_MEDIA): `deletePrivate(large)`, `deletePrivate(small)`, `deleteUpload(upload)`. 캐시 비우기 없음.
  - `DmPurgeOriginalJobHandler`(PURGE_ORIGINAL/DM_MEDIA): `ProfilePurgeOriginalJobHandler`와 같음.
  - `MediaJobProcessor.fail`: `DM_MEDIA`·`PROCESS` 최종 실패면 사진 행만 잠그고 PROCESSING일 때만 `markFailed()` + `onDmMediaDropped`. (`failure_notified`는 false로 두어 게시기가 알린다.)

- [ ] **Step 1: 테스트**(기존 프로필 처리기 테스트의 가짜 저장소·러너를 따라) — 정상: `dm/…/l.webp`·`s.webp`가 비공개로 올라가고 READY·크기 기록·업로드 삭제·NAS `dm/yyyy/MM/{id}.jpg`; 처리 중 REMOVED가 됨 → 두 키를 지우고 READY로 안 바꿈; READY 재실행 → 업로드만 지움; `putPrivate` 실패 → 두 키 지우고 예외; DELETE·PURGE가 정해진 키·경로만 지움; 프로세서: DM PROCESS 3번 실패 → 사진 FAILED·`DELETE_MEDIA`·`PURGE_ORIGINAL` 생김, 이미 REMOVED면 그대로; 워커 컨텍스트에 세 처리기 빈이 있음.
- [ ] **Step 2:** `./gradlew test --tests 'com.theclimbingnight.media.worker.*'` 실패 → 구현 → `./gradlew test` 전체 PASS.
- [ ] **Step 3: 커밋** `Feat(api) : 워커에 DM 사진 변환 추가`.

### Task 5: DM 사진 게시기와 `dm.image.failed` (api)

**Files:**
- Create: `.../dm/service/DmImagePoster.java`, `.../dm/service/event/DmImageFailedEvent.java`, `.../dm/realtime/dto/DmImageFailedEventData.java`
- Modify: `.../dm/realtime/DmEventListener.java`, `.../dm/realtime/DmEventPublisher.java`(`IMAGE_FAILED = "dm.image.failed"`)
- Test: `.../dm/service/DmImagePosterTest.java`(통합), `.../dm/service/DmImagePosterRaceTest.java`(두 스레드), `.../dm/realtime/DmEventPublisherTest.java`(추가), `apps/api/src/test/java/com/theclimbingnight/DmSocketIntegrationTest.java`(추가), `.../dm/push/DmPushNotifierTest.java`(사진 본문 케이스가 없으면 추가)

**Interfaces:**
- Consumes: Task 1·3, `DmMessageWriter.append`, `DmAccess`, `UserRepository.findAllByIdForShare`, `UserBlockRepository.existsBetween`, `MediaJobScheduler.onDmMediaDropped`, 03 `DmSocketRegistry.send`.
- Produces:
  - `record DmImageFailedEvent(long roomId, long mediaId, long uploaderId, String clientMessageId)`.
  - `DmImagePoster`(`@Component`, `TransactionTemplate` 주입):
    - `@Scheduled(fixedDelay = 2_000) void run()` → `publishReady()` 뒤 `notifyFailed()`. 한 사진의 예외는 경고 로그(`FailureSummary`처럼 예외 객체 없이)만 남기고 다음 사진으로.
    - `int publishReady()` — `findReadyUnpostedIds(50)`마다 `publishOne(id)`, 게시한 수.
    - `void publishOne(long mediaId)` — 한 트랜잭션: 잠그지 않고 사진을 읽어 방·올린 사람을 알고, 1:1이면 상대 id를 정함 → 사용자 공유 잠금(id 오름차순) → 방 `findByIdForUpdate` → 사진 `findByIdForUpdate` 다시 READY·`messageId` null인지(아니면 끝) → 판정: 올린 사람 비활성, 활성 멤버 아님, 1:1이고 상대 없음·비활성·차단 → `markRemoved` + `onDmMediaDropped` + `DmImageFailedEvent`. 아니면 `writer.append(room, DmMessage.image(…, clientMessageId))` → `attachMessage(id)`.
    - `int notifyFailed()` — `findFailedUnnotifiedIds(50)`마다 사진 잠금, FAILED·미통지면 `markFailureNotified` + `DmImageFailedEvent`.
  - `DmEventListener`: `DmImageFailedEvent` `AFTER_COMMIT` → `dmEventExecutor` → `DmEventPublisher.imageFailed(event)` → `registry.send(List.of(uploaderId), {"type":"dm.image.failed","data":{roomId,mediaId,clientMessageId}})`.

- [ ] **Step 1: 테스트**
  - 게시기: READY 사진 → IMAGE 메시지 하나, `clientMessageId`가 사진 것과 같음, `dm_media.message_id` 채워짐, 방 `last_message_id` 이동, `DmMessageCreatedEvent` 발행(푸시·실시간은 기존 리스너); 두 번 돌려도 메시지 하나; 올린 사람이 나간 뒤 → REMOVED·`DELETE_MEDIA`·`PURGE_ORIGINAL`·`DmImageFailedEvent`·메시지 없음; 1:1 차단(어느 쪽이든) → 같음; 1:1 상대 탈퇴 → 같음; 단체방에서 다른 멤버가 올린 사람을 차단 → 게시됨; FAILED → 이벤트 한 번, 두 번째 `notifyFailed`는 없음; 한 사진에서 예외가 나도 다음 사진은 게시됨.
  - 경합(`DmImagePosterRaceTest`, 실제 트랜잭션·`CountDownLatch`): (a) 나가기 트랜잭션이 방 잠금을 쥔 채 멈춘 동안 `publishOne` 시작 → 나가기 커밋 뒤 게시기가 REMOVED로 끝남, 메시지 없음. (b) 반대로 게시기가 방 잠금을 쥔 채 멈춘 동안 나가기 시작 → 게시 메시지가 먼저, 나가기 LEFT 시스템 메시지가 뒤(id 순서). (c) 탈퇴(`UserService.withdraw`)가 사용자 잠금을 쥔 동안 게시기 → REMOVED. (d) 같은 사진에 `publishOne` 두 스레드 → 메시지 하나.
  - 이벤트: `imageFailed`가 올린 사람에게만 감(다른 멤버 연결은 못 받음). 소켓 통합 테스트: READY 사진을 게시기로 게시 → 상대 연결이 `dm.message.created`(`type:"IMAGE"`, `image.largeUrl` 있음)를 받고, 보낸 사람 연결은 `clientMessageId`까지 받음; 나간 뒤 게시 → 보낸 사람 연결이 `dm.image.failed`.
  - 푸시: IMAGE 메시지 본문이 `사진을 보냈어요`(단체방은 `닉네임: 사진을 보냈어요`).
- [ ] **Step 2:** `./gradlew test --tests '*DmImagePoster*' --tests '*DmEventPublisherTest' --tests '*DmSocketIntegrationTest' --tests '*DmPushNotifierTest'` 실패 → 구현 → `./gradlew test` 전체 PASS. 워커 프로필은 `app.scheduling.enabled=false`라 `DmImagePoster` 빈이 떠도 `run()`이 돌지 않는다. `WorkerContextTest`에 `ScheduledAnnotationBeanPostProcessor` 빈이 없다는 단언이 없으면 추가한다.
- [ ] **Step 3: 커밋** `Feat(api) : DM 사진 게시기와 실패 이벤트 추가`.

### Task 6: 삭제·신고 처리·탈퇴 때 사진 정리 (api)

**Files:**
- Create: `.../dm/service/DmImageCleanup.java`
- Modify: `.../dm/service/DmMessageCommandService.java`(`delete`), `.../moderation/service/ModerationService.java`(`act`의 RESTORE·DISMISS), `.../dm/service/DmWithdrawalListener.java`, `.../moderation/repository/ReportRepository.java`(필요하면 `existsByTargetTypeAndTargetIdAndStatus`), `docs/content-todo.md` 41번 줄(DM 사진: 수집 항목, 지운 사진은 변환본 바로·NAS 원본 30일 뒤, 신고가 걸려 있으면 처리 때까지, 확정 숨김이면 보존 [확인 필요])
- Test: `.../dm/service/DmImageCleanupTest.java`(통합), `.../moderation/service/ModerationServiceTest.java`(추가), `.../dm/service/DmWithdrawalListenerTest.java`(추가)

**Interfaces:**
- Consumes: Task 1 `DmMediaRepository.findByMessageId`·`findAllByUploaderIdAndStatusIn`, `MediaJobScheduler.onDmMediaDropped`.
- Produces: `DmImageCleanup`(`@Component`, 호출한 쪽 트랜잭션에 참여):
  - `void dropIfDeletedAndUnreported(DmMessage lockedMessage)` — IMAGE이고 지웠고, 상태가 HIDDEN이 아니고, 그 메시지에 OPEN 신고가 없고, 사진이 REMOVED가 아니면 사진을 잠가 `markRemoved` + `onDmMediaDropped`.
  - `void dropPendingOf(long uploaderId)` — UPLOADING·PROCESSING, 그리고 READY이면서 `messageId` null인 사진을 잠가 REMOVED + `onDmMediaDropped`(이벤트 없음, 탈퇴한 사람 연결은 이미 닫힘).
  - 부르는 곳: `delete` 끝(메시지 잠금 뒤), `ModerationService.act`의 RESTORE·DISMISS에서 DM이면 `close` 뒤에 메시지를 잠가 부름(HIDE는 부르지 않음), `DmWithdrawalListener.on` 끝(방 처리 뒤).

- [ ] **Step 1: 테스트** — 신고 없는 사진 메시지 지우기 → REMOVED·정리 작업 두 줄·이후 운영진 응답 `image` null; OPEN 신고가 있을 때 지우기 → 사진 READY 그대로·운영진 응답 5분 주소 있음; 그 신고를 DISMISS → 정리됨; RESTORE → 정리됨; HIDE 뒤 보낸 사람이 지움 → 남음; 지우지 않은 사진의 신고를 DISMISS → 그대로; 글 메시지 지우기는 사진 조회도 안 함; 탈퇴 → UPLOADING·PROCESSING·미게시 READY는 REMOVED, 게시된 사진은 READY 그대로(상대 기록으로 남음), 대기 중 PROCESS 작업은 CANCELLED.
- [ ] **Step 2:** `./gradlew test --tests '*DmImageCleanupTest' --tests '*ModerationServiceTest' --tests '*DmWithdrawalListenerTest'` 실패 → 구현 → `./gradlew test` 전체 PASS.
- [ ] **Step 3: 커밋** `Feat(api) : DM 사진 삭제·탈퇴 정리 추가`.

### Task 7: 앱 — 사진 준비·올리기 큐 (mobile)

**Files:**
- Create: `apps/mobile/lib/dm-image-sender.ts`
- Modify: `apps/mobile/types/api/dm.ts`(`DmImageResponse`, `DmMessageResponse.image`, `DmAdminMessageResponse.image`, `DmImageUploadResponse`, `DmImageStatusResponse`), `apps/mobile/lib/dm-api.ts`(`startImage`, `completeImage`, `image`), `apps/mobile/lib/dm-messages.ts`(`LocalMessage` 확장, `previewText`의 `사진` → `사진을 보냈어요`), `apps/mobile/lib/upload-photos.ts`(`prepareDmPhoto`, `saveUnderLimit` 재사용), `apps/mobile/lib/upload-media.ts`(`putOnce`를 `putFile(upload: {url; headers}, file: {uri; byteSize}, onSent)`로 export, 기존 호출은 그대로 동작), 목 서버 픽스처가 `DmMessageResponse`를 만들면 `image: null` 추가
- Test: `apps/mobile/lib/__tests__/dm-image-sender.test.ts`, `apps/mobile/lib/__tests__/upload-photos.test.ts`(추가), `apps/mobile/lib/__tests__/dm-messages.test.ts`(추가)

**Interfaces:**
- Produces:
  - 타입: `DmImageResponse { mediaId; width; height; largeUrl: string; smallUrl: string; urlExpiresAt: string }`, `DmImageUploadResponse { mediaId; status; url: string | null; headers: Record<string,string> | null; expiresAt: string | null }`, `DmImageMediaStatus = 'UPLOADING'|'PROCESSING'|'READY'|'FAILED'|'REMOVED'`, `DmImageStatusResponse { mediaId; status: DmImageMediaStatus; messageId: number | null; image: DmImageResponse | null }`.
  - `dmApi.startImage(roomId, { clientMessageId, contentType: 'image/jpeg', byteSize })` → `POST /dm/rooms/{id}/images`, `completeImage(mediaId)`, `image(mediaId)` → `GET /dm/images/{mediaId}`.
  - `LocalMessage = DmMessageResponse & { local?: 'sending' | 'failed' | 'uploading' | 'processing'; localImage?: LocalImage }`, `LocalImage { uri: string; width: number; height: number; progress: number /* 0~1 */; mediaId?: number; preparedUri?: string; assetUri: string; errorText?: string }`. 기존 `mergeMessages`는 그대로(같은 `clientMessageId`가 오면 로컬을 지운다).
  - `prepareDmPhoto(asset: ImagePickerAsset): Promise<PreparedPhoto>` — 긴 변 2048 이하로 디코딩 → 거의 무손실 JPEG 중간 파일 → `saveUnderLimit(q => writeSrgbJpeg(중간, null, q*100))` → 중간 파일 삭제. 오류는 `PhotoError`.
  - `lib/dm-image-sender.ts`:
    - `export const DM_IMAGE_PICK_LIMIT = 10`
    - `sendDmImages(client: QueryClient, roomId: number, me: DmSenderResponse, assets: ImagePickerAsset[]): void` — 고른 순서대로 로컬 IMAGE 메시지(`id` 음수, `local:'uploading'`, `progress:0`, 미리보기 `uri` = asset uri)를 바로 캐시 끝에 넣고 큐에 올린다.
    - 큐는 모듈 하나, 한 번에 한 장: `prepareDmPhoto` → `startImage` → `putFile`(진행률을 `progress`로, 실패하면 한 번 더) → `completeImage` → `local:'processing'`, `mediaId` 기록. 어느 단계든 실패면 `local:'failed'`, `errorText = errorMessage(error)`.
    - `retryDmImage(client, roomId, clientMessageId): void` — 새 `clientMessageId`로 바꾸고 `uploading`으로 다시 큐에(`preparedUri`가 있으면 준비를 건너뜀).
    - `discardDmImage(client, roomId, clientMessageId): void` — 로컬 메시지 지움, 준비한 파일 삭제.
    - `markDmImageFailed(client, roomId, clientMessageId): void` — 그 로컬을 `failed`, `errorText = '사진을 보내지 못했어요'`.
    - `checkPendingDmImages(client, roomId): Promise<void>` — `processing`이고 `mediaId`가 있는 로컬마다 `image(mediaId)`; FAILED·REMOVED면 `markDmImageFailed`, 404도 실패로. READY·게시됨이면 그대로(빈 곳 채우기가 대신한다).
    - 서버 메시지가 로컬을 대신하면(`mergeMessages`가 지움) 준비한 파일은 큐가 complete 뒤에 지운다(complete 성공 = 서버가 업로드를 받음).
  - 테스트에서는 `prepareDmPhoto`·`putFile`을 `jest.mock`으로 바꾼다.

- [ ] **Step 1: 테스트**(`mockServer`, fake timers) — 3장 고르면 로컬 3개가 즉시 고른 순서로 생기고 요청은 한 장씩 차례로(두 번째 `startImage`는 첫 `complete` 뒤); 진행률 콜백이 `progress`에 반영; complete 뒤 `processing`·`mediaId`; PUT이 두 번 실패하면 `failed`(그 뒤 장은 계속); `startImage` 403 `DM_CANNOT_SEND` → `failed`·`errorText`는 서버 문구; `retryDmImage`가 새 `clientMessageId`로 보내고 준비는 다시 안 함; `discardDmImage`가 로컬을 지움; `checkPendingDmImages`가 FAILED·404 → `failed`, PROCESSING → 그대로; 같은 `clientMessageId`의 서버 IMAGE 메시지가 `mergeMessages`로 들어오면 로컬이 사라짐. `prepareDmPhoto`: 4000×3000 → 2048 긴 변으로 `manipulate`·`writeSrgbJpeg(…, null, 85)`, 15MB 넘으면 70으로 다시. `previewText`: IMAGE → `사진을 보냈어요`, 단체방 `별이: 사진을 보냈어요`.
- [ ] **Step 2:** `pnpm test -- dm-image-sender upload-photos dm-messages` 실패 → 구현 → 통과, `pnpm typecheck`.
- [ ] **Step 3: 커밋** `Feat(mobile) : DM 사진 올리기 큐 추가`.

### Task 8: 앱 — 실패 이벤트·처리 중 확인 (mobile)

**Files:**
- Modify: `apps/mobile/types/api/dm-events.ts`(`dm.image.failed`), `apps/mobile/lib/dm-events.ts`, `apps/mobile/hooks/use-room-messages.ts`(방 들어올 때·`dmSocket.onOpen`에서 `catchUp` 뒤 `checkPendingDmImages`), `apps/mobile/hooks/use-dm-realtime.ts`(필요하면)
- Test: `apps/mobile/lib/__tests__/dm-events.test.ts`(추가), `apps/mobile/hooks/__tests__/use-room-messages.test.tsx`(추가)

**Interfaces:**
- Consumes: Task 7 `markDmImageFailed`, `checkPendingDmImages`; 03 `applyDmEvent`, `dmSocket.onOpen`.
- Produces:
  - `DmEvent`에 `{ type: 'dm.image.failed'; data: { roomId: number; mediaId: number; clientMessageId: string } }`.
  - `applyDmEvent`: `dm.image.failed` → 그 방 캐시가 있으면 `markDmImageFailed`, 무효화 없음.

- [ ] **Step 1: 테스트** — `dm.image.failed`가 같은 `clientMessageId` 로컬만 `failed`로, 캐시 없는 방은 그대로; 서버 IMAGE `dm.message.created`(내 `clientMessageId`)가 `processing` 로컬을 한 번만 대신(이벤트가 두 번 와도 하나); 연결이 끊긴 사이 실패 → 다시 연결(`onOpen`) 뒤 `GET /dm/images/{id}` 한 번 → `failed`; 끊긴 사이 게시됨 → `after` 빈 곳 채우기로 서버 메시지가 들어오고 로컬은 사라짐.
- [ ] **Step 2:** `pnpm test -- dm-events use-room-messages` 실패 → 구현 → 통과.
- [ ] **Step 3: 커밋** `Feat(mobile) : DM 사진 실패 이벤트 반영`.

### Task 9: 앱 화면 — 사진 버튼·말풍선·전체 화면·운영진 신고 (mobile)

**Files:**
- Create: `apps/mobile/components/dm/ImageBubble.tsx`, `apps/mobile/components/dm/PhotoViewer.tsx`, `apps/mobile/components/dm/DmPhoto.tsx`
- Modify: `apps/mobile/components/dm/MessageInput.tsx`(왼쪽 사진 버튼, `onPickImages`), `apps/mobile/components/dm/MessageBubble.tsx`(IMAGE면 `ImageBubble`, 로컬 이미지 실패 메뉴는 이미지 재시도·삭제로), `apps/mobile/components/dm/MessageMenu.tsx`(필요하면), `apps/mobile/app/dm/[id]/index.tsx`(고르기 → `sendDmImages`, 전체 화면 상태), `apps/mobile/components/admin/ReportTargetRow.tsx`(DM 맥락의 사진 썸네일·누르면 전체 화면)
- Test: `apps/mobile/__tests__/dm-room.test.tsx`(추가), `apps/mobile/components/dm/__tests__/DmPhoto.test.tsx`(또는 화면 테스트 안에서), 운영진 신고 화면 테스트(있는 파일에 추가)

**Interfaces:**
- Consumes: Task 7 `sendDmImages`·`retryDmImage`·`discardDmImage`·`DM_IMAGE_PICK_LIMIT`·`dmApi.image`, `LocalMessage.localImage`.
- Produces:
  - `DmPhoto({ image: DmImageResponse; size: 'large' | 'small'; style; placeholderSmall?: boolean })` — `expo-image` `source={{ uri, cacheKey: \`dm-${mediaId}-${size}\` }}`, large일 때 small을 `placeholder`(같은 cacheKey 규칙)로. `onError`면 `dmApi.image(mediaId)`로 한 번 새 주소를 받아 다시 그림, 또 실패하면 `textMuted` 아이콘과 `사진을 불러오지 못했어요`.
  - `ImageBubble({ message: LocalMessage; onOpen(image: DmImageResponse): void })` — 크기: 폭 최대 240pt, 비율은 `width/height`를 0.5~2로 잘라 `contentFit="cover"`, 모서리는 기존 말풍선 규칙. 로컬(`uploading`·`processing`)은 `localImage.uri`를 `blurRadius`로 흐리게 + 아래쪽 얇은 진행 막대(`accent`, `scaleX`로 `progress`, `processing`이면 좌우로 흐르는 반복 애니메이션). `failed`는 `danger` 테두리 + 경고 아이콘(02의 실패 말풍선과 같은 모양). 서버 메시지로 바뀌는 순간 02의 "홀드가 켜진다"(scale 1 → 1.04 → 1, `accent` 테두리 opacity 0 → 1 → 0). 상태 문구(삭제·확인 중·가림)면 사진 대신 기존 상태 말풍선. 차단 접기는 기존 `BlockedFold` 그대로.
  - `PhotoViewer({ image: DmImageResponse | null; onClose(): void })` — RN `Modal`(투명 아님, 검은 바탕), large를 `contain`. 두 손가락 확대 1~4배, 두 번 탭 1↔2배, 확대 안 된 상태에서 아래로 끌면 닫힘(끈 거리만큼 바탕 opacity 감소). 닫기 버튼(`X`, 접근성 `닫기`), 안드로이드 뒤로 가기로 닫힘. `useReducedMotion`이면 전환 없이.
  - `MessageInput`: 왼쪽 44×44 버튼(`ImageSquare`, `surface` 바탕, 접근성 `사진 보내기`), 누르면 `onPickImages()`. 방 화면이 `launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: DM_IMAGE_PICK_LIMIT, orderedSelection: true, quality: 1 })`로 고르고, 취소면 아무것도 안 함, 실패면 기존 `ErrorBanner`. 보낼 수 없는 방(1:1 상대 비활성)에서도 버튼은 보이고 서버 오류로 실패 말풍선(글과 같은 규칙).
  - 운영진 `ReportTargetRow` DM 맥락: 사진 메시지는 64×64 small 썸네일(`DmPhoto`, 5분 주소), 누르면 `PhotoViewer`.

- [ ] **Step 1:** 디자인 스킬 세 개(frontend-design, ui-ux-pro-max:design, taste-skill:redesign-skill)를 불러 읽고 02 디자인 방향 문서의 말풍선·홀드 효과·실패 말풍선 규칙을 확인한다. 설치된 `expo-image`의 `cacheKey`·`placeholder`·`blurRadius`, gesture-handler 3.3의 `Gesture.Pinch`·`Gesture.Tap().numberOfTaps(2)`·`Gesture.Pan`, RN Modal 안에서 `GestureHandlerRootView`가 필요한지 소스로 확인한다.
- [ ] **Step 2: 테스트** — 방 화면: 사진 버튼 → 고르기 목(2장) → 로컬 말풍선 2개(`사진 보내는 중`), `POST /dm/rooms/7/images`가 차례로; 서버 IMAGE 메시지가 오면 사진(`cacheKey` `dm-31-large`)으로 바뀜; 실패 말풍선 꾹 → `다시 보내기`·`삭제`, 삭제하면 사라짐; 사진 누르면 전체 화면, `닫기`로 닫힘; `HIDDEN_PENDING` 사진 메시지는 사진 없이 `운영진 확인 중인 메시지예요`; 고르기 취소면 요청 없음. `DmPhoto`: `onError` → `GET /dm/images/31` 한 번 뒤 새 주소, 두 번째 실패면 `사진을 불러오지 못했어요`. 운영진 신고: DM 사진 메시지 썸네일이 보이고 누르면 전체 화면.
- [ ] **Step 3:** `pnpm test -- dm-room DmPhoto ReportTargetRow` 실패 확인 → 구현 → `pnpm lint && pnpm typecheck && pnpm test` 전체 통과.
- [ ] **Step 4: 커밋** `Feat(mobile) : DM 사진 말풍선과 전체 화면 추가`.

---

## 기기 확인 (계획 끝, 리뷰·revise-claude-md 뒤 사용자와)

진짜 API로 두 계정 로그인이 되면 그쪽이 우선이다(이월: 진짜 API·두 계정). 키가 없으면 03과 같은 목 서버 방식으로 한다. 서버 쪽(게시기·경합·주소 조건)은 Task 2~6 통합 테스트가 맡고, 기기 확인은 앱 동작을 본다.

### 규칙 (`CLAUDE.local.md`)

- 켜져 있던 시뮬레이터·에뮬레이터는 쓰지 않는다. 새로 만들고 끝나면 지운다. Metro 8090, 목 서버 8091. 끝나면 두 포트가 비었는지 확인.
- 개발 서버를 `CI=1`로 켜지 않는다. iOS 빌드에 `CODE_SIGNING_ALLOWED=NO`를 쓰지 않는다. 환경 파일을 만들거나 읽지 않고 `EXPO_PUBLIC_API_URL=http://localhost:8091 pnpm start --port 8090`처럼 명령줄로 준다.
- iOS 빌드 중엔 Android 에뮬레이터를 켜지 않는다. 새 AVD가 adb에 안 잡히면 멈추고 알린다. Android는 `adb reverse tcp:8090 tcp:8090`·`tcp:8091 tcp:8091`.
- 이 계획은 네이티브 의존성을 추가하지 않는다(expo-image·picker·manipulator·Skia·gesture-handler 모두 이미 있음). 기존 Debug 빌드를 다시 설치해 써도 된다.
- 시뮬레이터 앨범에 넣을 사진: 큰 가로 JPEG(4000×3000), 세로 HEIC(iOS), 넓은 색역(Display P3) 사진 하나씩. `xcrun simctl addmedia`, Android는 `adb push` 뒤 미디어 스캔.

### 목 서버 (03의 스크래치패드 `server.js`를 복사해 늘린다, 저장소에 넣지 않음)

- `POST /api/v1/dm/rooms/:id/images` → `{ mediaId, status:'UPLOADING', url:'http://localhost:8091/__r2/<key>', headers:{}, expiresAt }`. `PUT /__r2/*`는 몸을 받아 크기를 기록(`Content-Length` 확인). `complete` → PROCESSING. 3초 뒤 READY로 보고 IMAGE 메시지를 만들어 `dm.message.created`(보낸 사람에게만 `clientMessageId`), 사진 주소는 `http://localhost:8091/__r2/<key>?exp=…`가 그대로 받은 JPEG를 돌려줌.
- 조종: `POST /__mock/image-fail {mediaId}`(FAILED + `dm.image.failed`), `POST /__mock/image-hold {on}`(켜면 READY로 안 넘김), `POST /__mock/expire-urls {on}`(켜면 `/__r2` GET이 403 → 주소 다시 받기 확인), 기존 `drop`·`mute-events`·`say`·`status`·`requests`.

### 확인 항목 (새 iOS 시뮬레이터 = 사용자 1, 새 Android 에뮬레이터 = 사용자 2)

1. 사진 3장을 고르면 흐린 미리보기 3개가 고른 순서로 바로 생기고, 진행 막대가 차고, 처리 뒤 상대 화면에 3장이 1초 안에 나타난다. 내 화면에서는 임시 말풍선이 같은 자리에서 사진으로 켜진다(중복 없음).
2. 세로 HEIC·P3 사진의 방향과 색이 앨범과 같다(이월: 이미지 편집의 HEIC 세로·P3 확인을 DM 경로로도). 업로드 요청 기록의 `Content-Length`가 앱이 보낸 `byteSize`와 같다(이월: Blob PUT·Content-Length).
3. 사진을 누르면 전체 화면, 두 손가락 확대·두 번 탭·아래로 끌어 닫기, Android 뒤로 가기로 닫기.
4. `image-fail` → 실패 말풍선, 꾹 눌러 `다시 보내기`로 성공, `삭제`로 사라짐.
5. `mute-events` 켜고 `image-fail` → 다시 연결(`drop`) 뒤 실패 말풍선이 된다. `image-hold` 중 `drop` → 다시 연결 뒤 게시되면 사진이 한 번만 보인다.
6. `expire-urls` 켜고 앱 캐시에 없는 사진(새 방 열기) → 한 번 다시 받아 보인다. 끄지 않으면 `사진을 불러오지 못했어요`. 한 번 본 사진은 `expire-urls`를 켜도 캐시로 보인다(`cacheKey`).
7. 사진 메시지를 `/__mock/status`로 HIDDEN_PENDING → 사진이 사라지고 상태 문구. 목록 미리보기가 `사진을 보냈어요`(단체방은 `닉네임: 사진을 보냈어요`).
8. 운영진 신고 화면의 DM 사진 썸네일과 전체 화면.
9. 밝은·어두운 모드에서 처리 중·실패 말풍선 대비, `useReducedMotion`(시뮬레이터 동작 줄이기) 켜면 켜짐·흐름 애니메이션 없이 끝 상태.

결과는 항목별 PASS/FAIL과 근거(스크린샷 경로·요청 기록 시각)로 보고한다. 버그가 나오면 재현 단계와 증거만 적고 고치지 않는다(고치는 건 사용자 확인 뒤).

## 작업 방식

- 브랜치 `feat/dm-images`(`dev`에서 땀). 첫 커밋에 이 계획을 넣는다(`Docs : DM 사진 메시지 구현 계획 추가`).
- 리뷰 강도는 `medium`을 제안한다(실행 전에 승인받음). 근거: 게시기와 나가기·차단·탈퇴의 경합, 비공개 주소 노출 조건, 워커 실패 경로와 삭제 정리 규칙은 틀려도 화면에서 잘 안 보인다. api·워커·앱 세 곳이 함께 바뀐다.

## 끝난 뒤

- 메모리 `plan4-carry-forward.md`의 DM 줄을 정리하고 남는 것을 넣는다: 배포 뒤 확인(운영 MySQL V16 validate, 실기기 사진 업로드·presigned GET이 R2 S3 주소로 열리는지, `dm/` 접두사에 수명 주기 규칙이 없는지, NAS `dm/` 원본 폴더 권한 10001:10001), 앱 종료 때 임시 말풍선이 사라지는 한계.
