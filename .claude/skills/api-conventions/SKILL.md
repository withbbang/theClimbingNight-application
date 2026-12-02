---
name: api-conventions
description: apps/api 와 apps/mobile · apps/web 이 공유하는 REST 규약 — URL 설계, 응답 래퍼, 에러 코드, 페이징, 네이밍. 엔드포인트를 만들거나 호출 코드를 쓸 때 참조.
---
# API 규약

## URL
- `/api/v1/<복수 명사>`: `GET /api/v1/posts` · `POST /api/v1/posts` · `GET /api/v1/posts/{id}`
- URL에 동사 금지. 행위는 HTTP 메서드로. 리소스로 표현이 안 되는 액션만 `POST /api/v1/meetups/{id}/join`.
- 하위 리소스: `GET /api/v1/posts/{id}/comments`, 대댓글은 `parentId` 필드로 (URL 중첩은 2단계까지).
- 쿼리 파라미터는 camelCase: `?from=2026-01-01&period=MONTH`.

## 응답 래퍼
성공:
```json
{ "success": true, "data": { "id": 1, "title": "예시", "createdAt": "2026-11-23T13:00:00+09:00" } }
```
실패:
```json
{ "success": false, "error": { "code": "COMMON_NOT_FOUND", "message": "요청한 항목을 찾을 수 없습니다." } }
```
- `data` 는 객체 또는 배열. `null` 응답은 204 로.
- HTTP 상태: 200 조회/수정 · 201 생성 · 204 삭제 · 400 검증 실패 · 401 인증 필요 · 403 권한 없음 · 404 없음 · 405 지원하지 않는 메서드 · 409 충돌 · 415 지원하지 않는 요청 형식 · 429 시도 제한 · 500 서버 오류 · 503 외부 서비스 일시 장애.

## 에러 코드
- 형식 `<DOMAIN>_<REASON>` 대문자 스네이크. `ErrorCode` enum 한 곳에서 관리 (`apps/api/.../common/ErrorCode.java`).
- `message` 는 사용자에게 그대로 보여줘도 되는 **한국어 완성 문장**. 스택트레이스·클래스명 금지.
- 검증 실패(`@Valid`)는 `COMMON_VALIDATION_FAILED` + `error.fields: [{ field, reason }]`.

| 코드 | 상태 | 뜻 |
|---|---|---|
| `COMMON_VALIDATION_FAILED` | 400 | 요청 필드 검증 실패 |
| `COMMON_NOT_FOUND` | 404 | 리소스 없음 |
| `COMMON_METHOD_NOT_ALLOWED` | 405 | 지원하지 않는 HTTP 메서드 |
| `COMMON_UNSUPPORTED_MEDIA_TYPE` | 415 | 지원하지 않는 Content-Type |
| `COMMON_CONFLICT_RETRY` | 409 | 교착·잠금 대기 초과로 롤백됨. 데이터는 그대로이니 잠시 뒤 다시 시도 |
| `COMMON_INTERNAL_ERROR` | 500 | 처리되지 않은 서버 오류 |
| `AUTH_REQUIRED` | 401 | 로그인 필요 또는 토큰 만료. 클라이언트는 재로그인으로 보낸다 |
| `AUTH_FORBIDDEN` | 403 | 역할 부족 (예: 일반회원이 동호회원 전용 기능 호출) |
| `AUTH_SIGNUP_EXPIRED` | 400 | 가입 시간이 지났습니다. 처음부터 다시 로그인해 주세요. |
| `AUTH_INVALID_SOCIAL_TOKEN` | 401 | 소셜 로그인 정보를 확인하지 못했습니다. 세션 만료가 아니라 소셜 토큰 검증 실패이므로 재로그인 처리와 구분한다 |
| `AUTH_PROVIDER_UNAVAILABLE` | 503 | 로그인 서비스에 일시적인 문제가 있습니다. 잠시 후 다시 시도해 주세요. |
| `AUTH_ALREADY_REGISTERED` | 409 | 이미 가입된 계정입니다. 다시 로그인해 주세요. |
| `USER_NICKNAME_INVALID` | 400 | 닉네임은 2~16자의 한글, 영문, 숫자, 밑줄(_)만 쓸 수 있습니다. |
| `USER_NICKNAME_TAKEN` | 409 | 이미 사용 중인 닉네임입니다. |
| `USER_BIO_INVALID` | 400 | 자기소개는 150자, 4줄까지 쓸 수 있어요. |
| `ROSTER_CSV_INVALID` | 400 | CSV 형식이 올바르지 않습니다. 첫 줄에 '소모임닉네임' 머리글이 있어야 하고 따옴표가 올바르게 닫혀야 합니다. |
| `ROSTER_CSV_ENCODING` | 400 | CSV 파일을 UTF-8로 저장해 다시 올려 주세요. |
| `ROSTER_CSV_TOO_MANY_ROWS` | 400 | CSV는 한 번에 5,000행까지 올릴 수 있습니다. |
| `MEMBERSHIP_ALREADY_MEMBER` | 409 | 이미 동호회원입니다. |
| `MEMBERSHIP_REQUEST_PENDING` | 409 | 이미 심사 중인 신청이 있습니다. |
| `MEMBERSHIP_REQUEST_ALREADY_REVIEWED` | 409 | 이미 처리된 신청입니다. |
| `ROSTER_ALREADY_LINKED` | 409 | 다른 회원과 연결된 명부 항목입니다. |
| `MEMBERSHIP_LINKED_ELSEWHERE` | 409 | 이 회원은 이미 다른 명부 항목에 연결되어 있습니다. |
| `MEETUP_START_IN_PAST` | 400 | 시작 시각은 지금 이후여야 합니다. |
| `MEETUP_ALREADY_STARTED` | 409 | 이미 시작한 벙입니다. |
| `MEETUP_ENDED` | 409 | 이미 끝난 벙입니다. |
| `MEETUP_CANCELED` | 409 | 취소된 벙입니다. |
| `MEETUP_ROSTER_REQUIRED` | 403 | 동호회원 명부와 연결된 계정만 신청할 수 있습니다. |
| `MEETUP_ALREADY_APPLIED` | 409 | 이미 신청한 벙입니다. |
| `MEETUP_APPLICATION_REMOVED` | 409 | 운영진이 내보낸 벙에는 다시 신청할 수 없습니다. |
| `MEETUP_APPLICATION_NOT_ACTIVE` | 409 | 이미 취소되었거나 내보낸 신청입니다. |
| `PENALTY_NOT_LATE_CANCEL` | 409 | 늦은 취소로 표시된 신청이 아닙니다. |
| `PENALTY_ALREADY_EXISTS` | 409 | 이미 블랙리스트에 기록된 건입니다. |
| `PENALTY_ALREADY_REVOKED` | 409 | 이미 취소된 블랙리스트 기록입니다. |
| `MEDIA_UNAVAILABLE` | 503 | 사진·영상 올리기를 잠시 쓸 수 없습니다. 잠시 후 다시 시도해 주세요. |
| `POST_UPLOAD_INCOMPLETE` | 409 | 아직 올라가지 않은 사진이나 영상이 있습니다. 다시 올려 주세요. |
| `POST_VIDEO_DAILY_LIMIT` | 429 | 오늘은 영상을 더 올릴 수 없어요. 내일 다시 올려 주세요. |
| `PROFILE_IMAGE_BUSY` | 409 | 앞서 올린 사진을 적용하는 중이에요. 잠시 뒤 다시 해 주세요. |
| `PROFILE_IMAGE_UPLOAD_INCOMPLETE` | 409 | 사진이 아직 올라가지 않았어요. 다시 올려 주세요. |
| `POST_NOT_DRAFT` | 409 | 이미 게시한 글입니다. |
| `POST_NOT_EDITABLE` | 409 | 숨겨지거나 삭제된 글은 고칠 수 없습니다. |
| `BLOCK_SELF` | 400 | 자기 자신은 차단할 수 없습니다. |
| `REPORT_SELF` | 400 | 내 글은 신고할 수 없습니다. |
| `REPORT_ALREADY_SUBMITTED` | 409 | 이미 신고한 항목입니다. |
| `DM_CANNOT_SEND` | 403 | 메시지를 보낼 수 없어요. |
| `DM_ROOM_FULL` | 409 | 대화방은 100명까지 들어올 수 있어요. |
| `DM_GROUP_TOO_SMALL` | 400 | 단체방은 두 명 이상 골라 주세요. |
| `DM_CANNOT_INVITE` | 403 | 초대할 수 없는 사용자가 있어요. |
| `DM_NOT_GROUP` | 409 | 1:1 대화에서는 할 수 없어요. |
| `DM_RATE_LIMITED` | 429 | 메시지를 너무 빨리 보내고 있어요. 잠시 뒤 다시 보내 주세요. |
| `DM_IMAGE_UPLOAD_INCOMPLETE` | 409 | 사진이 아직 올라가지 않았어요. 다시 올려 주세요. |
| `AUTH_WEB_CODE_INVALID` | 400 | 코드가 맞지 않거나 시간이 지났어요. 앱에서 새 코드를 받아 주세요. |
| `AUTH_WEB_CODE_RATE_LIMITED` | 429 | 코드를 너무 여러 번 입력했어요. 1분 뒤 다시 해 주세요. |
| `AUTH_CSRF_REJECTED` | 403 | 요청을 확인하지 못했어요. 페이지를 새로 고친 뒤 다시 해 주세요. |
| `USER_ROLE_SELF` | 400 | 자기 자신의 등급은 바꿀 수 없어요. |
| `USER_ROLE_LAST_ADMIN` | 409 | 운영진이 한 명은 있어야 해요. |
| `USER_ROLE_NOT_MEMBER` | 409 | 명부에 연결된 동호회원만 운영진이 될 수 있어요. |
| `USER_ROLE_UNCHANGED` | 409 | 이미 그 등급이에요. |
| `USER_WITHDRAW_LAST_ADMIN` | 409 | 운영진이 한 명은 있어야 해요. 다른 회원을 운영진으로 지정한 뒤 탈퇴해 주세요. |

- `REPORT_SELF`는 내 글뿐 아니라 나 자신(사용자 대상)을 신고해도 같은 코드다.
- 401은 두 종류다. `AUTH_REQUIRED`는 세션이 없거나 만료된 것이라 로그인 화면으로 보내고, `AUTH_INVALID_SOCIAL_TOKEN`은 소셜 토큰 검증 실패라 세션 만료가 아니다.
- `@PublicApi` 엔드포인트도 `Authorization` 헤더가 있는데 무효·만료면 401 `AUTH_REQUIRED`를 준다. 헤더가 아예 없을 때만 비로그인으로 처리한다.
- 관리자 웹은 `Authorization` 헤더 대신 `tcn_admin` 쿠키 세션을 쓴다. `@PublicApi`에서는 무효·만료 쿠키를 무시하고 비로그인으로 처리한다(헤더 무효만 401). 쿠키로 인증된 쓰기는 `X-Admin-Web: 1`과 Origin이 맞지 않으면 403 `AUTH_CSRF_REJECTED`다.
- 리프레시 토큰은 회전하며 한 번만 쓸 수 있다. 클라이언트는 리프레시 요청을 single-flight(동시에 하나만)로 보내야 한다. 같은 토큰의 중복 요청은 `AUTH_REQUIRED`(401)를 받는다.

도메인별 코드는 기능을 만들 때 이 표에 추가한다.

## 페이징
- 목록(게시판·공지 등): 요청 `?page=0&size=20` (0-based, size 최대 100). 응답 `data: { items: [...], page, size, totalElements, totalPages }`.
- 무한 스크롤(피드·댓글·DM): 커서 방식. 요청 `?cursor=<불투명 문자열>&size=20`, 응답 `data: { items: [...], nextCursor }` (`nextCursor`가 `null`이면 끝).
- DM `after` 조회: 오래된 → 최신 순으로 최대 100개. 더 있으면 `nextCursor`는 마지막 메시지 id의 10진 문자열이고 다시 `after`로 보낸다. `cursor`와 같이 쓰면 400.
- DM 같은 `clientMessageId`를 다른 방에서 다시 보내면 400 `COMMON_VALIDATION_FAILED`(field `clientMessageId`).

## DM 사진
- `POST /api/v1/dm/rooms/{id}/images` `{ clientMessageId, contentType: "image/jpeg", byteSize(1~15,728,640) }` → 201 `data: { mediaId, status, url, headers, expiresAt }`. `url`·`headers`·`expiresAt`은 UPLOADING일 때만 있고 아니면 `null`. presigned PUT은 15분. 같은 `clientMessageId`로 다시 부르면 같은 방이면 같은 사진을 돌려주고(UPLOADING이면 새 PUT 주소), 다른 방이거나 같은 값의 글 메시지가 있으면 400 `COMMON_VALIDATION_FAILED`. 제한은 10초 30개와 24시간 200장(429 `DM_RATE_LIMITED`). 1:1 차단·상대 탈퇴는 403 `DM_CANNOT_SEND`.
- `POST /api/v1/dm/images/{mediaId}/complete` → 200 `data: { mediaId, status, messageId, image }`. 올라간 크기가 다르거나 없으면 409 `DM_IMAGE_UPLOAD_INCOMPLETE`. UPLOADING이 아니면 상태만 준다.
- `GET /api/v1/dm/images/{mediaId}` → 200 같은 모양. 올린 사람은 언제나, 다른 멤버는 메시지가 보일 때만. `image`(`DmImageResponse`)는 메시지가 VISIBLE·지우지 않음이고 사진이 READY일 때만 있다(presigned GET 1시간).
- 세 경로 모두 방 활성 멤버·올린 사람이 아니면 404. R2가 꺼져 있으면 503 `MEDIA_UNAVAILABLE`.

## WebSocket (DM 실시간)
- 주소 `wss://<도메인>/api/v1/dm/ws?ticket=<티켓>`. 서버 → 앱 한 방향이고, 앱이 보낸 글은 무시한다.
- 티켓: `POST /api/v1/dm/ws-tickets`(로그인 필요) → 201 `data: { ticket, expiresAt }`. 30초 안에 한 번만 쓸 수 있다. 티켓이 없거나 쓴 것·만료된 것·탈퇴한 사용자면 핸드셰이크가 401이다.
- 글 이벤트 하나가 JSON 하나다. 봉투는 REST 래퍼의 `data`와 맞춘 `{ "type": "...", "data": { ... } }`.
- 이벤트는 커밋 뒤에만 나가고(롤백된 요청은 이벤트 없음), 큐가 넘치면 버린다. 앱은 다시 연결할 때와 방에 들어갈 때 REST로 맞춘다.

| type | data | 받는 사람 |
|---|---|---|
| `ping` | 없음(`{"type":"ping"}`) | 연결마다 25초마다. 앱이 60초 동안 아무것도 못 받으면 끊긴 것으로 보고 다시 연결한다 |
| `dm.message.created` | `{ roomId, message }` (`message`는 REST `DmMessageResponse`와 같은 모양) | 그 메시지를 볼 수 있는 활성 멤버(보낸 사람 포함). `message.clientMessageId`는 보낸 사람에게만 담긴다 |
| `dm.message.updated` | `{ roomId, message }` 삭제·숨김·복원. 커밋 뒤 다시 읽은 최신 상태 | 위와 같은 멤버, 모두 같은 내용(`clientMessageId`는 `null`) |
| `dm.room.read` | `{ roomId, userId, lastReadMessageId }` | 활성 멤버 |
| `dm.room.updated` | `{ roomId }` 멤버·이름 변경. 방 정보를 다시 불러오라는 신호 | 활성 멤버 + 방금 나간 사람 |
| `dm.image.failed` | `{ roomId, mediaId, clientMessageId }` 사진 처리 최종 실패, 또는 게시기가 버렸을 때(나감·1:1 차단·상대 탈퇴·보낸 사람 비활성) | 올린 사람 |

- 닫는 코드: `4000` 연결 1시간 만료, `4001` 한 사용자 연결 5개 초과(가장 오래된 것), `4003` 탈퇴, `4500` 서버가 보내기 실패·버퍼 초과로 믿을 수 없는 연결을 끊음(Spring `CloseStatus.SESSION_NOT_RELIABLE`). 앱은 코드와 상관없이 다시 연결한다(1·2·4·8·16·30초, 열리면 1초로 초기화). 탈퇴했으면 티켓 발급이 401이라 기존 로그아웃 흐름을 탄다.

## 네이밍
- JSON 키 camelCase. 날짜·시각은 ISO-8601 오프셋 포함 문자열.
- DTO 클래스: 요청 `Xxx<행위>Request`(`PostCreateRequest`, `PostUpdateRequest`) / 응답 `XxxResponse`. 앱·웹 타입도 같은 이름으로 `types/api/xxx.ts`.

## 클라이언트 쪽 구현
- `lib/api.ts` 의 `apiFetch<T>()` 하나로 호출한다. `success: false` 면 `ApiError(code, message)` 를 throw.
- mobile: 절대 주소(`EXPO_PUBLIC_API_URL`) + `Authorization: Bearer` 토큰. `AUTH_REQUIRED` 는 한 곳에서 받아 로그인 화면으로 보낸다.
- web: 같은 주소의 `/api/*` 상대 경로. Next.js rewrites 가 API 로 전달한다.
- React Query 키: `['posts']`, `['posts', id]`. 변이 후 관련 키 invalidate.
