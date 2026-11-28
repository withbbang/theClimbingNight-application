# 2단계 영상 설계

작성 2026-11-28. 피드 설계(`2026-11-26-phase2-feed-design.md`) 11장의 4번 작업. 피드 설계 8·9·10장의 영상 관련 내용을 구체화하고, 다른 곳은 그 문서와 프로필 설계(`2026-11-28-phase2-profile-design.md`)를 따른다.

표기: **(결정)** 사용자가 정한 것, **(제안)** 설계자가 정한 것으로 사용자가 바꿀 수 있다.

## 1. 목적

회원이 볼더링 완등·리드 등반 영상을 사진과 함께 올리고, 피드에서 소리 없이 자동 재생으로 본다. 사진 피드와 같은 흐름(앱 압축 → presigned 업로드 → 워커 변환 → R2 공개본)에 영상을 얹는다.

성공: 회원이 따로 안내받지 않아도 3분 이하 영상을 사진과 섞어 올리고, 피드에서 스크롤하며 영상이 자연스럽게 재생된다.

실패로 볼 것(기술적으로 동작해도): 영상 변환 때문에 숨김 격리·사진 처리가 수 분씩 밀림 / 워커가 NAS 메모리를 압박해 다른 서비스가 느려지거나 OOM으로 죽음 / 영상에 촬영 위치(GPS)가 남아 공개됨 / 피드 스크롤 중 영상 여러 개가 동시에 재생되거나 다른 카드의 영상이 나옴(재활용 버그) / 셀룰러에서 사용자가 모르게 데이터를 많이 씀.

## 2. 범위

### 하는 것

- 게시물에 사진과 영상 섞기 **(결정: A안)**. 한 게시물 최대 10개 중 영상 최대 3개 (제안: 개수는 상수)
- 영상 길이 최대 3분 **(결정)**
- 앱 압축(`react-native-compressor`), presigned PUT 한 번으로 업로드
- 워커 변환: H.264 MP4 720p 한 벌 + 포스터·썸네일 WebP **(결정: 화질 A안)**, VAAPI 우선·실패 시 소프트웨어 인코딩
- 워커 안 영상 전용 스레드 **(결정: B안)**
- 피드 자동 재생(보일 때만, 소리 꺼짐) + 셀룰러 자동 재생 끄기 설정 **(결정: B안)**
- 상세 화면 재생(소리·컨트롤)
- 숨김 격리·복원·삭제·30일 원본 정리·탈퇴를 영상 파일까지 넓히기 **(결정: 기존 `POST_MEDIA` 확장 A안)**

### 안 하는 것

- 앱 안 영상 자르기·편집. 3분을 넘으면 거절하고 갤러리에서 잘라 오게 한다 (제안: 5번 이미지 편집 뒤에도 범위 밖)
- 카메라로 바로 찍기 (지금 작성 화면과 같음)
- 480p 등 여러 화질, HLS 적응형 스트리밍 **(결정: A안)**
- 올리는 도중 앱을 떠났을 때 이어 올리기·백그라운드 업로드 **(결정: A안)**
- 프로필 사진·댓글에 영상
- PiP, 백그라운드 재생, 잠금 화면 재생 정보 (제안)

## 3. 권한과 노출

피드 설계 3장 그대로. 영상도 미디어 한 개로 세고, 비로그인 맛보기 3개 안의 영상은 재생할 수 있다(공개 버킷이라 어차피 공개).

## 4. 게시물 규칙 (제안, 피드 설계 4장에 덧붙임)

- 미디어 1~10개, 그중 `VIDEO` 0~3개. 넘으면 `COMMON_VALIDATION_FAILED`(400). 앱은 고를 때 막는다.
- 순서는 사용자가 고른 순서. 대표 썸네일(프로필 격자, 처리 중 띠)은 지금처럼 **첫 미디어의 `t.webp`**다. 첫 미디어가 영상이면 그 영상의 포스터에서 만든 썸네일이 쓰인다.
- 프로필 격자 칸: 미디어 중 영상이 하나라도 있으면 오른쪽 위에 재생 아이콘, 아니고 2개 이상이면 지금의 겹친 아이콘. 둘 다면 재생 아이콘을 우선한다.
- 하루 상한 (설계자 제안): 한 사용자가 최근 24시간 동안 **게시한**(DRAFT를 벗어난) 글의 영상과 이번 요청의 영상을 합쳐 10개를 넘으면 `POST_VIDEO_DAILY_LIMIT`(429)로 거절한다. "최근 24시간"은 글을 게시한 시각(`posts.submitted_at`, DRAFT를 벗어날 때 정함)으로 센다. 초안을 만든 시각으로 세면 하루 전에 만들어 둔 초안을 나중에 게시해 상한을 넘길 수 있고, `published_at`은 처음 보일 때 정해져 처리 중인 글이 빠진다. 지운 글의 영상도 센다. 버려진 초안은 세지 않는다. 업로드가 공개 버킷에 닿지 않고 1일 수명 주기로 지워지므로 상한의 목적(`media-public` 용량)과 무관하고, 세면 회선 문제로 "다시 올리기"를 반복한 정상 사용자가 막힌다. (검토 뒤 수정, 설계자 결정)
  - 검사는 초안 만들기와 게시 확정 두 곳에서 한다(초안을 여러 개 만들어 두고 한꺼번에 게시하는 경우를 막으려고). 게시 확정 쪽은 사용자 행을 잠근 뒤 센다(동시 게시).
  - 429가 압축을 끝낸 뒤에야 나오는 것은 받아들인다. 하루 10개는 정상 사용에서 드물어서 압축 전 남은 개수 조회 API는 만들지 않는다. 앱은 429면 고른 미디어와 본문을 남기고 문구만 보인다.

## 5. 앱 압축 (제안)

### 라이브러리 **(근거 보고 뒤 확정)**

| 후보 | 근거 | 판단 |
|---|---|---|
| `expo-image-picker`의 `videoExportPreset` | 설치된 타입(~58.0.10)에 iOS 전용·deprecated | Android 압축 불가, 제외 |
| `ffmpeg-kit-react-native` | 마지막 배포 6.0.2(2025-01), 프로젝트 은퇴 | 제외 |
| **`react-native-compressor` 2.0.6** (2026-11-02) | 타입: `Video.compress(uri, { compressionMethod, maxSize, bitrate, preserveMetadata, getCancellationId, progressDivider }, onProgress)`, `cancelCompression`, `activateBackgroundTask`/`deactivateBackgroundTask`, `getVideoMetaData`, `createVideoThumbnail`. `preserveMetadata: false`면 GPS·생성일을 출력에 넣지 않음. iOS 13.4+ | **채택** |

- 의존성: `react-native-compressor` + peer `react-native-nitro-modules`(>=0.35, 현재 0.37.2). 둘 다 SDK 58 호환 목록(`expo/bundledNativeModules.json`)에 없는 외부 패키지라 `pnpm add`로 넣는다. 네이티브 코드라 개발 빌드를 새로 한다.
- config plugin: `app.plugin.js`가 아무것도 하지 않는다(`config => config`). 넣지 않아도 되지만 넣어도 해가 없다. 넣지 않는다 (설계자 결정).
- **계획 첫 단계의 확인(스파이크)**: RN 0.88·New Architecture에서 iOS·Android 개발 빌드가 되는지, iPhone HEVC·HDR(10-bit) 원본이 H.264로 바뀌는지와 색이 바래지 않는지, 세로 영상 회전이 맞는지, `preserveMetadata: false`가 회전 정보까지 지우지는 않는지.
  - **확인 결과 (2026-11-28, 통과)**: RN 0.88·New Arch에서 iOS 시뮬레이터·Android 에뮬레이터 개발 빌드 성공. 출력은 모두 H.264 720×1280(긴 변 1280), 회전은 화면에 맞게 픽셀로 돌려 저장(회전 행렬 없음), `location`·`ISO6709` 태그 없음(`creation_time`만 남음), 3분 HEVC HDR 원본(274MB) → 81.6MB·약 40초(시뮬레이터). iOS는 HDR 원본을 8-bit H.264로 바꾸되 BT.2020/HLG 색 태그를 그대로 남긴다. Android 10-bit HEVC는 에뮬레이터에 Main10 디코더가 없어 확인하지 못했다(압축이 오류로 끝남, 실기기 확인 필요).
- **확인이 실패하면 (결정: A안)**: 계획을 두 갈래로 나눈다. API·워커·재생은 앱 압축과 무관하게 진행하고, 앱의 압축·업로드 단계만 이 확인을 관문으로 둔다. 실패하면 그 단계에서 멈추고 이 장(앱 압축)만 사용자에게 다시 받는다. 위치 정보를 누가 지우는지, 150MB 상한과 presigned 유효 시간, 개인정보처리방침 문구도 그때 함께 다시 정한다. 워커는 어떤 MP4든 검사하고 다시 변환하므로(7장) 서버 쪽은 바뀌지 않는다. 대안을 미리 설계하지 않는다.

### 값

| 항목 | 값 |
|---|---|
| 방식 | `compressionMethod: 'manual'`, `maxSize: 1280`(긴 변), `bitrate: 3_500_000`, `preserveMetadata: false` |
| 길이 상한 | 3분. 고른 직후 `asset.duration`(ms, 없으면 `getVideoMetaData`)으로 확인하고 180,500ms를 넘으면 압축 전에 거절 |
| 압축 뒤 크기 상한 | 150MB (피드 설계 그대로). 3분·3.5Mbps면 약 80MB라 정상은 걸리지 않는다 |
| 원본이 이미 작을 때 | 그래도 압축한다(`preserveMetadata: false`라 원본을 그대로 쓰면 위치 정보가 남는다) |
| 포스터 미리보기 | 작성 화면 띠에만 쓴다. `createVideoThumbnail`로 만든다. 서버에 올리지 않는다 |

- 압축은 고른 순서대로 한 번에 하나씩 한다(기기 메모리·발열). 사진은 지금처럼 `preparePhoto`.
- 사진 보관함 권한 문구를 "게시물에 올릴 사진과 영상을 고르려고…"로 바꾼다(`app.config.ts`의 `expo-image-picker` plugin). `mediaTypes: ['images', 'videos']`. 고를 때 압축하지 않는다(`videoExportPreset` 기본 Passthrough 유지).

### 문구 (제안, 화면 작업 때 다듬는다)

| 상황 | 문구 |
|---|---|
| 3분 초과 | 3분 이하 영상만 올릴 수 있어요. 갤러리에서 잘라서 다시 골라 주세요. |
| 영상 4개째 | 영상은 한 게시물에 3개까지 올릴 수 있어요. |
| 압축 실패 | 영상을 준비하지 못했어요. 다른 영상을 골라 주세요. |
| 압축 뒤 150MB 초과 | 영상이 너무 커서 올릴 수 없어요. 더 짧게 잘라서 골라 주세요. |
| 업로드 실패(재시도 뒤) | 영상을 올리지 못했어요. 연결을 확인하고 다시 시도해 주세요. |
| 앱을 떠나 중단됨 | 올리기가 중단됐어요. 다시 올려 주세요. |
| 하루 상한(서버) | 오늘은 영상을 더 올릴 수 없어요. 내일 다시 올려 주세요. |
| 재생 실패 | 영상을 재생할 수 없어요. |

## 6. 업로드 (제안)

- **presigned PUT 한 번으로 충분하다.** 파일 하나가 최대 150MB이고, R2 단일 PUT 한도(5GiB) 안이며 Cloudflare Tunnel을 거치지 않는다. multipart는 쓰지 않는다.
- 초안 만들기(`POST /api/v1/posts`)의 `media[]` 항목:
  - 사진: `{ contentType: 'image/jpeg', byteSize ≤ 15MB, width, height }` (지금 그대로)
  - 영상: `{ contentType: 'video/mp4', byteSize ≤ 150MB(157,286,400), width, height, durationMs ≤ 180,500 }`
  - 업로드 키 `uploads/{hex}.mp4`. presigned URL은 Content-Type·Content-Length를 서명한다(사진과 같음).
- presigned URL 유효 시간: 사진 15분, **영상 60분**. 영상 3개(최대 약 450MB, 보통 약 240MB)를 느린 회선에서 차례로 올리면 15분 안에 마지막 파일을 시작하지 못할 수 있다.
- 올리기: 파일을 메모리에 다 올리지 않고 디스크에서 보내며 진행률을 받는다. 후보는 `expo-file-system`(설치된 ~58의 `legacy` `createUploadTask`, 진행률 콜백·`BINARY_CONTENT`)이고, 직접 의존성으로 `pnpm expo install expo-file-system`. 사진도 같은 경로로 바꿀지는 빌더가 정한다. **presigned 서명과 실제 `Content-Length` 헤더가 맞는지 실기기로 확인한다**(사진 Blob PUT도 아직 실기기 미확인, 이월 항목).
- 재시도: 파일마다 한 번 더(지금 사진과 같음). 또 실패하면 멈추고 위 문구.
- 앱을 떠났을 때 **(결정: A안)**: 압축·업로드 동안 `expo-keep-awake`로 화면을 켜 두고, `Video.activateBackgroundTask`로 iOS가 주는 짧은 유예 시간만 이어 간다. 앱이 다시 활성화됐을 때 진행 중이던 압축·업로드가 실패했으면 "올리기가 중단됐어요" 문구를 보이고, 고른 미디어와 본문을 화면에 남겨 "다시 올리기" 버튼으로 처음부터(새 초안) 한다. 남은 초안·업로드 객체는 기존 24시간 초안 정리와 `uploads/` 1일 수명 주기가 지운다.
- 진행률 표시: "준비 중 2/3"(압축, 파일별 0~100%) → "올리는 중 45%"(전체 바이트 기준). 압축을 취소할 수 있게 `getCancellationId`를 받아 둔다(화면을 닫으면 취소).
- **구현에서 달라진 점**: 업로드는 `expo-file-system`의 FOREGROUND 세션으로 한다(BACKGROUND 세션은 시뮬레이터에서 앱이 죽었다). 표시는 "올리는 중 n/m"이고, 바이트 진행 콜백이 한 번 온 뒤에야 퍼센트를 덧붙인다(시뮬레이터는 콜백이 오지 않아 n/m만 보인다. 실기기 확인은 아래 "배포 뒤 확인 목록").

## 7. 워커 변환 (제안)

### 결과물

| 파일 | 키 | 내용 |
|---|---|---|
| 영상 | `p/{hex}/v.mp4` | H.264 Main, 긴 변 1280px 이하(키우지 않음), 최대 30fps(`-fpsmax 30`), VBR 목표 2.5Mbps·최대 4Mbps, GOP 2초, AAC 128kbps 스테레오 48kHz(소리 트랙이 없으면 없음), `-movflags +faststart` |
| 포스터 | `p/{hex}/d.webp` | 회전 반영 프레임 하나, 긴 변 1080px WebP. 시점은 `min(1초, 길이/2)` |
| 썸네일 | `p/{hex}/t.webp` | 같은 프레임, 긴 변 480px WebP |

- 포스터·썸네일은 사진의 `d.webp`·`t.webp`와 같은 접미사라, 격자·처리 중 띠·운영진 신고 목록은 고치지 않아도 첫 미디어 썸네일을 보여 준다.
- `post_media.width`·`height`는 변환된 MP4를 ffprobe로 읽은 값, `byte_size`는 `v.mp4` 크기, `duration_ms`는 변환본 길이.

### ffmpeg 구성

1. **검사(ffprobe)**: `-protocol_whitelist file -f mov`로 업로드 파일을 읽어 `format=duration`, 첫 영상 스트림의 `codec_name,width,height`, 소리 스트림 유무를 파일로 받는다. 다음이면 **바로 실패(재시도 없음)**: 영상 스트림 없음, 코덱이 `h264`·`hevc`가 아님, 길이 > 181초, 한 변 > 4096px. 실패는 처리기가 `UnprocessableMediaException`(새 예외)을 던지고 `MediaJobProcessor`가 재시도 없이 `FAILED`로 끝내 사진·게시물도 `FAILED`가 된다.
2. **인코딩 (VAAPI 우선)**: 디코딩·회전·축소·메타데이터 제거는 소프트웨어 필터, 인코딩만 하드웨어로 한다. 입력은 앱이 이미 720p H.264로 줄인 파일이라 소프트웨어 디코딩 부담이 작고, `autorotate`·`sidedata` 필터를 하드웨어 프레임에 거는 문제를 피한다.
   - 공통: `-nostdin -v error -y -threads 2 -protocol_whitelist file -f mov -i <in>` / `-map 0:v:0 -map 0:a:0? -dn -sn -map_metadata -1 -map_chapters -1` / `-vf "scale=<긴 변 1280 이하>,sidedata=mode=delete,metadata=mode=delete,…"` / `-fpsmax 30` / `-c:a aac -b:a 128k -ac 2 -ar 48000` / `-movflags +faststart` / 출력은 작업 폴더의 `v.mp4`.
   - VAAPI: `-vaapi_device /dev/dri/renderD128`, 필터 끝에 `format=nv12,hwupload`, `-c:v h264_vaapi -profile:v main -rc_mode VBR -b:v 2500k -maxrate 4000k -g <fps×2>`.
   - 소프트웨어: `-c:v libx264 -preset veryfast -profile:v main -crf 23 -maxrate 4000k -bufsize 8000k -pix_fmt yuv420p -g <fps×2>`.
   - 회전: ffmpeg 기본 `autorotate`가 화면 회전 행렬을 반영해 세운 뒤, `sidedata=mode=delete`가 행렬을 지워 플레이어가 두 번 돌리지 않는다. 실제 회전 결과는 계획의 테스트 영상(세로 촬영)으로 확인한다.
   - HDR(10-bit) 입력은 `format=yuv420p`로 8-bit로 내린다(톤 매핑 없음, 앱 압축이 이미 SDR로 바꿨으면 해당 없음).
3. **VAAPI → 소프트웨어 전환**: 워커가 뜰 때 `/dev/dri/renderD128`이 없으면 로그를 남기고 소프트웨어로만 한다. 장치가 있는데 VAAPI 인코딩이 0이 아닌 코드로 끝나면 같은 시도 안에서 소프트웨어로 한 번 더 하고, 경고 로그에 stderr 꼬리를 남긴다. 연속 3번 VAAPI가 실패하면 워커가 재시작될 때까지 VAAPI를 건너뛴다(로그 1번).
4. **포스터**: 변환된 `v.mp4`에서 프레임 하나를 뽑아 기존 `ImageTranscoder` 규칙(WebP 품질 80, 메타데이터 제거, 원본보다 키우지 않음)으로 `d.webp`·`t.webp`. 입력 형식만 `-f mov`로 바꾼다.
5. **변환 결과 검사**: ffprobe로 `v.mp4`의 크기·길이를 읽는다. 공개본은 화면에 보일 정보만 남는다.

- 타임아웃(ffmpeg 한 번): 영상 인코딩은 `60초 + 길이 × 2`(3분이면 7분), 포스터·검사는 지금 사진 값(30초). `app.worker.video-ffmpeg-timeout-factor` 같은 설정으로 바꿀 수 있게 둔다(이름은 빌더).
  - **구현에서 달라진 점**: VAAPI 시도 한 번은 `60초 + 길이 × 1`, 소프트웨어 시도는 `60초 + 길이 × 2`다(멈춘 VAAPI를 일찍 끊고 소프트웨어로 넘어가려고).
- **VAAPI 사용 판정(구현)**: 장치 파일 유무만 보지 않는다. 워커가 뜰 때 1초짜리 합성 영상을 `h264_vaapi`로 인코딩해 보고(`VaapiProbe`), 되면 VAAPI를 쓴다. 드라이버가 없거나 권한이 없을 때도 첫 작업 전에 걸러진다.
- **드라이버·처리 시간 실측**: [실측 전] 워커 이미지에 `intel-media-va-driver-non-free`와 `i965-va-driver-shaders`를 둘 다 넣었다(libva가 고른다). NAS에서 어느 쪽이 열리는지, 3분 세로 영상 3개짜리 글의 처리 시간은 배포 뒤 적는다.
- NAS 원본: 업로드 파일(앱이 압축한 MP4) 그대로 `yyyy/MM/{post_media_id}.mp4`. `OriginalStore.save`에 확장자를 받게 한다. 앱이 위치 정보를 이미 지웠고, 외부에 나가지 않는다.
- 안전 플래그는 지금처럼: 입력 형식 고정(`-f mov`), `-protocol_whitelist file`, `-nostdin`, 명시적 `-map`(데이터·자막·첨부 스트림 버림). 사진 쪽 `-f jpeg_pipe`는 그대로.

### 워커 실행 구조 **(결정: B안)**

- 같은 워커 컨테이너·같은 JVM에 루프 스레드 두 개:
  - `media-worker`(MAIN): 영상 변환을 뺀 모든 작업. 지금 루프 그대로.
  - `media-worker-video`(VIDEO): 영상의 `PROCESS`와, 다시 변환이 필요한 영상 `RELEASE`만.
- `media_jobs.lane`(`MAIN`, `VIDEO`) 컬럼을 둔다. `MediaJobScheduler`가 작업을 만들 때 영상의 `PROCESS`만 `VIDEO`, 나머지(영상의 `QUARANTINE`·`DELETE_MEDIA`·`PURGE_ORIGINAL`·`RELEASE` 포함)는 `MAIN`. `findClaimable`에 `lane` 조건을 넣는다. 우선순위는 줄 안에서 지금 표 그대로.
- 영상 `RELEASE` (검토 뒤 수정, 설계자 결정): 복원은 대부분 격리본 세 개를 새 키로 복사만 하면 되므로 MAIN에서 바로 한다(앞에 쌓인 영상 변환 뒤에서 수십 분 기다리지 않게). 격리본이 없어 다시 변환해야 할 때만, MAIN의 `RELEASE` 처리기가 같은 미디어의 `RELEASE` 작업을 `VIDEO` 줄로 하나 새로 만들고 끝난다. VIDEO 줄의 `RELEASE`는 격리본 확인을 건너뛰고 NAS 원본 → 업로드 순으로 다시 변환한다. 사진 `RELEASE`는 지금처럼 MAIN에서 다시 변환까지 한다(사진 변환은 수 초).
- 동시에 도는 ffmpeg는 영상 1 + 사진 1까지. 영상 줄은 한 번에 하나만 변환한다.
- 두 줄이 같은 게시물을 동시에 처리해도 READY 기록과 "모두 READY면 VISIBLE"은 지금처럼 게시물 행을 잠근 트랜잭션에서 하므로, 게시물은 한 번만 VISIBLE이 되고 `published_at`도 한 번만 찍힌다.
- `requeueStale`(10분 넘은 `RUNNING` 되돌리기)은 MAIN 루프만 돈다. 영상 작업 하나의 최악 시간(다운로드 + 인코딩 7분 + 포스터 + 업로드)이 10분에 가까우므로, `STALE_AFTER`를 **15분**으로 늘린다(구현됨).
- 종료: 종료 신호가 오면 두 루프 모두 새 작업을 가져가지 않는다. MAIN은 지금처럼 하던 작업을 마친다. VIDEO는 진행 중 ffmpeg를 멈추고(스레드 인터럽트 → `FfmpegProcessRunner`가 프로세스를 죽임) 그 작업을 **시도 횟수를 늘리지 않고** `QUEUED`로 되돌린다(배포할 때마다 재시도 횟수를 잃지 않게). 작업 폴더는 지운다. `STOP_TIMEOUT` 80초, `stop_grace_period` 90초는 그대로.

### 메모리·디스크 **(제약 반영, 제안)**

| 항목 | 값 | 이유 |
|---|---|---|
| worker `mem_limit` | 512m → **768m** | JVM 실사용 약 300~350MB(`-Xmx256m`, 메타스페이스 128m) + 영상 ffmpeg(720p 디코딩 + x264 veryfast 2스레드 약 150~250MB, VAAPI면 더 적음) + 사진 ffmpeg 약 50~100MB |
| JVM | `-Xmx256m` 그대로 | 파일은 스트림·디스크로만 다룬다 |
| 작업 폴더 | NAS 디스크 폴더를 `/media/work`에 마운트, `java.io.tmpdir`로 지정 | 컨테이너 쓰기 계층 대신 정리하기 쉬운 곳. **tmpfs는 쓰지 않는다**(메모리 한도에 같이 잡힘) |
| 작업 폴더 최대 사용량 | 영상 줄 약 350MB(업로드 ≤ 150MB + 변환본 ≤ 약 100MB + 포스터) + 사진 줄 약 50MB ≈ **0.5GB** | 작업이 끝나면 지운다(지금의 `deleteRecursively`). 워커는 `java.io.tmpdir` 아래 전용 폴더(`/media/work/theclimbingnight-media`, 없으면 만듦)를 쓰고, 뜰 때 거기 남은 `media-*` 폴더를 모두 지운다(죽은 프로세스 찌꺼기). 공용 임시 폴더의 다른 프로그램 파일은 건드리지 않는다 |

- 합계 상한: 2.1GB → 약 **2.35GB**. NAS 여유 약 4.4GB 안. 처음 운영 배포 뒤 영상 3개짜리 글을 올려 `docker stats` 최대값을 `deploy/README.md` 6장에 적는다.

## 8. 상태와 작업 (제안, **결정: 기존 `POST_MEDIA` 확장 A안**)

### 데이터 (마이그레이션 V11)

```
post_media   type: IMAGE | VIDEO (값 추가), + duration_ms INT NULL
media_jobs   + lane VARCHAR(8) NOT NULL DEFAULT 'MAIN'
             인덱스 idx_media_jobs_claim → (status, lane, priority, next_run_at)
posts        + submitted_at DATETIME(6) NULL   -- V12. 게시 요청 시각(하루 상한), 기존 글은 COALESCE(published_at, created_at)
```

- `PostMedia.video(...)` 정적 생성자, `PostMedia.publicKeys()`: 사진이면 `[d.webp, t.webp]`, 영상이면 `[v.mp4, d.webp, t.webp]`. `QUARANTINE`·`RELEASE`·`DELETE_MEDIA` 처리기와 실패 정리(`deletePublicQuietly`)는 지금의 두 키 대신 이 목록을 돈다. 캐시 비우기 URL도 이 목록.
- 대상 종류는 `POST_MEDIA` 그대로라, 숨김·삭제·탈퇴가 부르는 `cancelQueued(…, POST_MEDIA, PROCESS)`·`findPostIdsWithFailedCleanup` 등은 고치지 않아도 영상까지 덮는다.

### 상태 전이

사진과 같다: `UPLOADING → PROCESSING → READY | FAILED`, 게시물 `DRAFT → PENDING → VISIBLE | FAILED`, 숨김 `HIDDEN_PENDING`·`HIDDEN`. 바뀌는 것만:

- `ProcessJobHandler`가 `media.getType()`으로 `ImageTranscoder`·`VideoTranscoder`(새 클래스)를 고른다. 공개본을 올린 뒤 게시물 행을 잠가 다시 PENDING인지 보고, 아니면 방금 올린 세 파일을 지우는 흐름은 같다.
- 재시도: 일시 오류는 1분 → 5분 → 3번째에 FAILED(지금 그대로). 검사 실패(`UnprocessableMediaException`)는 바로 FAILED.
- `ReleaseJobHandler`: 격리본 세 개가 다 있으면 새 키로 복사, 없으면 NAS 원본 → 업로드 순으로 다시 변환(영상은 `VideoTranscoder`). R2 서버 측 복사(CopyObject)는 5GiB까지 한 번에 된다.
- `QuarantineJobHandler`: 공개본 세 개를 비공개 `quarantine/`으로 옮기고 세 URL의 캐시를 비운다. 운영진 신고 목록의 격리 미리보기는 지금처럼 `d.webp`(영상이면 포스터)만 5분 presigned GET으로 보인다. 격리된 영상 자체를 재생해 보는 화면은 만들지 않는다 (설계자 결정: 판단은 포스터·본문·신고 사유로 하고, 필요하면 복원 전 NAS 원본을 직접 본다).
- 원본 보관과 30일 삭제, 탈퇴: 지금 흐름 그대로(`onPostRemoved`가 `DELETE_MEDIA` + 30일 뒤 `PURGE_ORIGINAL`). `PurgeOriginalJobHandler`는 경로만 보므로 `.mp4`도 지운다.

### 처리 중·실패 표시 (앱)

- 작성자: 지금의 처리 중 띠(`InProgressPosts`)에 그대로 나온다. 영상이 있는 글은 "영상을 처리하는 중이에요 · 몇 분 걸릴 수 있어요"로 문구만 바꾼다(첫 미디어 썸네일은 처리 전이라 없으니, 지금처럼 자리 표시). 처리 실패는 지금 문구 "다시 올려 주세요".
- 다른 사람: 처리 중·실패 글은 피드에 없다(지금 그대로).

## 9. 재생 (제안, **결정: 자동 재생 B안**)

라이브러리는 `expo-video` ~58.0.14 (`pnpm expo install expo-video`, SDK 58 호환 목록에 있음). config plugin은 `['expo-video', { supportsBackgroundPlayback: false, supportsPictureInPicture: false }]`로 넣는다(설치된 plugin 타입에 두 옵션이 있음).

### 피드

- **화면마다 플레이어 하나**: 피드 화면이 `useVideoPlayer(null)`로 플레이어 하나만 만든다. "지금 재생할 미디어"가 바뀔 때 `replaceAsync(새 URL)`. 카드마다 플레이어를 만들지 않아 FlashList 재활용 때 엉뚱한 영상이 붙지 않는다.
- **재생할 미디어 고르기**: FlashList `onViewableItemsChanged`(`itemVisiblePercentThreshold: 60`)로 보이는 카드 중 가장 위 카드 하나를 고르고, 그 카드 안에서 지금 넘겨 둔 장이 영상이면 그것을 재생한다. 사진 장이면 재생하지 않는다. 고른 미디어 id만 `VideoView`(그 플레이어 연결)를 그리고, 나머지 영상 장은 포스터(`expo-image`, `recyclingKey` = 미디어 id, `transition` 끔) + 재생 아이콘.
- 재생 설정: `muted = true`, `loop = true`, `audioMixingMode = 'mixWithOthers'`(소리를 끈 동안 다른 앱 음악을 멈추지 않음). 소리 버튼을 누르면 `muted = false`, `audioMixingMode = 'auto'`. 소리 켬 상태는 앱을 켜 둔 동안 기억하고(인스타그램처럼) 다음 영상에도 적용한다.
- 영상 장을 누르면 상세 화면으로 간다(사진과 같음). 두 번 탭 좋아요는 그대로.
  - **구현에서 달라진 점**: 상세 화면의 영상 장에는 두 번 탭 좋아요가 없다(기본 컨트롤이 터치를 받아야 해서). 피드 카드에서는 그대로다.
- 멈춤: 피드 탭을 벗어남(`useIsFocused`), 앱이 백그라운드로 감, 카드가 60% 아래로 내려감, 다른 장으로 넘김.
- `VideoView`: `nativeControls={false}`, `contentFit="cover"`(사진과 같은 비율 상자 안), Android는 `surfaceType="textureView"`(목록 안 애니메이션·겹침 때문에. 빌더가 실기기에서 성능을 보고 정한다).
- 첫 프레임 전에는 포스터를 그대로 보이다가 `onFirstFrameRender` 뒤에 영상이 덮는다(깜빡임 방지). 재생 오류면 포스터 위에 "영상을 재생할 수 없어요".
- 길이 표시: 영상 장 오른쪽 아래에 `0:42` 같은 길이(`durationMs`).

### 데이터 절약 **(결정: B안)**

- 마이 → 설정에 "셀룰러에서 영상 자동 재생"(기본 켬). 끄면 셀룰러일 때 포스터 + 재생 아이콘만 보이고, 누르면 상세로 간다.
- 연결 종류는 `expo-network`(~58.0.5, `pnpm expo install`)로 판단한다. 설치 뒤 실제 타입에서 상태 구독 API를 확인한다.
- 설정 저장: 기기별 값이라 서버에 두지 않는다. `@react-native-async-storage/async-storage`(SDK 58 목록 2.2.0)를 새로 넣지 않고, 이미 있는 `expo-secure-store`에 키 하나로 둔다 (설계자 결정, 의존성을 늘리지 않으려고. 토큰 전용 규칙과 섞이지 않게 키 이름을 `pref.` 접두로 구분).
- 동작 줄이기(reduced motion)가 켜져 있으면 연결 종류와 관계없이 자동 재생하지 않는다(움직이는 화면을 줄이는 설정이므로).

### 상세 화면

- 상세 화면도 자기 플레이어 하나. 지금 보이는 장이 영상이면 소리 켬(앱에서 소리 끔을 고른 적이 있으면 그 상태)으로 재생, 반복 없음, `nativeControls`(재생·탐색·전체 화면). 셀룰러 끄기 설정과 동작 줄이기는 상세에서는 자동 재생만 막고, 누르면 재생한다.
- 화면을 떠나면 멈추고 플레이어를 놓는다.

## 10. R2 용량·전송량 예상과 상한 (제안)

가정(추정): 월 영상 120개, 평균 60초. 공개본 2.6Mbps면 영상 하나 약 20MB(+포스터·썸네일 약 0.2MB).

| 항목 | 예상 | 비고 |
|---|---|---|
| `media-public` 증가 | 월 약 2.4GB, 1년 약 29GB | 무료 10GB를 약 4개월에 넘김. 넘으면 GB당 월 $0.015 → 1년 뒤 월 약 $0.3 |
| `media-incoming` | 하루치 업로드만(1일 수명 주기) + 격리본 | 평소 1GB 아래 |
| Class A(쓰기) | 영상 하나당 PUT 4번 안팎 | 무료 월 100만 회에 한참 못 미침 |
| Class B(읽기) | 캐시를 놓친 GET·범위 요청만 | 무료 월 1,000만 회. MP4는 Cloudflare 기본 캐시 대상 확장자이고, 무료 플랜 캐시 파일 크기 상한(512MB) 안이다 |
| 전송량(egress) | 과금 없음 | R2는 egress 무료. NAS 회선은 쓰지 않는다 |

- 코드 상한: 4장의 하루 10개 상한, 게시물당 3개, 3분, 150MB.
- 운영 상한: Cloudflare 대시보드의 R2 사용량 알림(청구 알림)을 `media-public` 50GB에 건다(`deploy/README.md` 8장에 절차). 넘으면 운영진이 정리 정책(예: 오래된 영상의 화질을 낮추기)을 그때 정한다. 자동 삭제는 하지 않는다.

## 11. API (제안, `api-conventions` 규약)

| 메서드·경로 | 바뀌는 것 |
|---|---|
| `POST /api/v1/posts` | `media[]`에 `video/mp4` + `durationMs` 허용, 영상 3개 상한, 하루 10개 상한(`POST_VIDEO_DAILY_LIMIT`), 영상 presigned 60분 |
| `POST /api/v1/posts/{id}/publish` | 그대로(HEAD로 크기 확인) |
| 게시물 응답의 `media[]` | `PostMediaResponse { id, type: 'IMAGE' \| 'VIDEO', url, thumbnailUrl, posterUrl, width, height, durationMs }`. 영상은 `url` = `v.mp4`, `posterUrl` = `d.webp`, `thumbnailUrl` = `t.webp`. 사진은 `posterUrl`·`durationMs`가 `null`. READY가 아니거나 숨김이면 URL은 지금처럼 `null` |
| 프로필 격자 항목 | `{ id, thumbnailUrl, mediaCount, hasVideo, status }` — `hasVideo` 추가 |

- 새 오류 코드: `POST_VIDEO_DAILY_LIMIT`(429, "오늘은 영상을 더 올릴 수 없어요. 내일 다시 올려 주세요."). `api-conventions` 스킬 표에 추가한다.
- `MEDIA_UNAVAILABLE` 문구를 "사진·영상 올리기를 잠시 쓸 수 없습니다…"로, `POST_UPLOAD_INCOMPLETE`를 "아직 올라가지 않은 사진이나 영상이 있습니다…"로 바꾼다(코드는 그대로). 스킬 표도 같이.

## 12. 인프라·문서 변경

- `apps/api/Dockerfile` worker 타깃: `ffmpeg`에 Intel VA 드라이버를 더한다. 베이스(`eclipse-temurin:17-jre`, Ubuntu)에서 J4125(Gemini Lake)의 H.264 인코딩이 열리는 드라이버를 **계획 첫 단계에서 NAS 실측**으로 고른다: 후보 `i965-va-driver-shaders`(multiverse) / `intel-media-va-driver-non-free`(multiverse). 확인은 워커 이미지 안에서 `vainfo`에 `VAProfileH264Main : VAEntrypointEncSlice`가 보이는지, 10초 테스트 영상의 `h264_vaapi` 인코딩이 되는지. 둘 다 안 되면 소프트웨어 인코딩만으로 출시하고 처리 시간을 실측해 이 문서를 고친다.
- `deploy/compose.yml` worker:
  - `devices: ["/dev/dri/renderD128:/dev/dri/renderD128"]`
  - `group_add: ["${DRI_RENDER_GID:?…}"]` — NAS에서 `ls -ln /dev/dri/renderD128`로 읽은 gid. 컨테이너는 uid 10001이라 장치 그룹이 있어야 연다.
  - `mem_limit: 768m`
  - 작업 폴더 볼륨 `${MEDIA_WORK_HOST_DIR:?…}:/media/work`, `JAVA_TOOL_OPTIONS`에 `-Djava.io.tmpdir=/media/work`
- 새 compose 전용 키: `DRI_RENDER_GID`, `MEDIA_WORK_HOST_DIR` → `deploy/.env.example`·`deploy/README.md` 5장 표. 앱 환경변수(`application.yml`)는 늘지 않는다(작업 폴더는 `java.io.tmpdir`로 받는다).
- `deploy/README.md`: 6장 메모리 표(worker 768m, 실측 칸), 8장에 작업 폴더 만들기·소유자(uid 10001), 렌더 장치 gid 확인, R2 사용량 알림.
- `docs/architecture.md`: 5장 메모리 표(worker 768m, 스레드 2개), 10장 2단계 요약(`post_media.duration_ms`, `media_jobs.lane`), 11장 미디어 처리의 "영상은 4번 계획" 문장을 이 문서 링크로.
- 피드 설계: 8장 변환 표의 영상 줄(포스터·키 이름), 워커 구성의 "동시성 1"과 ffmpeg 타임아웃, 11장 4번에 이 문서 링크.
- `.claude/rules/api.md`: 워커 줄(`lane`)과 영상 스레드 한 줄. `.claude/rules/mobile.md`: 영상은 화면당 플레이어 하나·`replaceAsync` 한 줄.
- `docs/content-todo.md`·`apps/web/content/privacy.ts`:
  - 개인정보처리방침: 수집 항목에 "게시물 영상", 처리 방식("크기를 줄인 사본과 미리보기 이미지를 만들어 보여 주고, 촬영 위치와 기기 정보는 앱에서 올리기 전에 지웁니다. 받은 파일은 동호회 서버에 보관합니다") [확인 필요]
  - 스토어 개인정보 라벨에 "사진 또는 동영상" 항목 확인 [확인 필요]
  - 이용약관의 게시물 권리·삭제 기준에 영상 포함 [확인 필요] (법률)

## 13. 테스트 (제안)

- API 단위(Mockito)·`@WebMvcTest`: 영상 스펙 검증 경계값(영상 3·4개, `durationMs` 180,500·180,501, 150MB 경계, 사진에 `durationMs`), 하루 상한 10·11번째, 응답의 `type`·`posterUrl`.
- 워커 단위: `VideoTranscoder`의 ffmpeg 인자(가짜 `ProcessRunner`), VAAPI 실패 → 소프트웨어 재시도, 장치 없음 → 소프트웨어만, 검사 실패 → 재시도 없는 실패, 타임아웃 계산.
- **실제 DB 테스트**(`@Transactional(propagation = NOT_SUPPORTED)` + `TransactionTemplate`으로 커밋 뒤 새로 읽기, 앞 작업에서 배운 것):
  1. 사진 1 + 영상 1 게시물: MAIN·VIDEO 두 줄이 각각 처리 → 게시물 VISIBLE 한 번, `published_at` 기록.
  2. 영상 처리 중 숨김: 공개본 세 개가 남지 않고, 격리 작업이 MAIN 줄에서 영상 처리를 기다리지 않음(줄 분리 확인).
  3. 영상 게시물 탈퇴·삭제: `DELETE_MEDIA` + 30일 `PURGE_ORIGINAL`이 생기고 처리기가 `v.mp4`까지 지움.
  4. 종료 중단: VIDEO 작업이 시도 횟수 그대로 `QUEUED`로 돌아감.
  5. 숨김 → 복원: 격리본 세 개가 MAIN 줄에서 새 키로 공개되고 예전 키는 지워짐. 격리본이 없으면 VIDEO 줄 `RELEASE`가 하나 생기고 그 작업이 다시 변환해 공개함.
  6. 하루 상한: 버려진 초안의 영상은 세지 않고, 게시한 글(지운 글 포함)의 영상은 셈. 25시간 전에 만든 초안을 1시간 전에 게시했으면 셈.
- 벌크 `@Modifying`(`lane` 조건이 붙는 `findClaimable`은 조회라 해당 없음, `cancelQueued`·`requeueStale` 등)은 `clearAutomatically`를 쓰지 않는다(지금 `claim`·`requeueStale`에 남아 있는 `clearAutomatically = true`는 이번에 건드리는 쿼리면 규칙대로 뺀다).
- 앱(jest-expo): 영상 고르기 검증(길이·개수·크기 문구), 업로드 진행률 표시, 중단 뒤 다시 올리기, 셀룰러 설정에 따른 자동 재생 여부, 재생 미디어 선택 로직(보이는 카드·넘긴 장)은 순수 함수로 빼서 단위 테스트(React Compiler 메모 문제를 피하려고).
- 수동: 워커 이미지로 실제 세로·가로·HEVC·소리 없는 영상을 변환해 보기. iOS·Android 실기기에서 피드 스크롤 재생·소리 버튼·셀룰러 설정 확인(확인용 기기 따로, 개발 서버 8090, `CLAUDE.local.md`).

## 14. 접근 방식 검토

**게시물 구성**: 섞기 + 영상 여러 개(채택, 사용자) / 섞기 + 영상 1개 / 영상 단독. 인스타그램과 같은 경험을 고른 대가로 카드 안 장마다 재생 관리가 필요하고 글 하나의 변환이 길어진다. 재생은 화면당 플레이어 하나로, 변환 대기는 영상 전용 스레드로 푼다.

**길이**: 3분(채택, 사용자) / 60초 / 90초. 리드 한 루트를 자르지 않고 담는다. 3분까지는 presigned PUT 하나로 구조가 같고 상수·타임아웃만 커진다.

**피드 재생**: 자동 재생 + 셀룰러 끄기 설정(채택, 사용자) / 자동 재생만 / 눌러야 재생.

**화질**: 720p 한 벌(채택, 사용자) / 720p + 480p / HLS. HLS는 격리·복원·캐시 비우기를 파일 묶음 단위로 다시 짜야 해서 뺐다.

**중단 처리**: 지금 규칙 유지 + 화면 켜 두기(채택, 사용자) / 돌아오면 이어 올리기 / 백그라운드 업로드. 백그라운드 업로드는 업로드 완료를 서버가 스스로 알아야 해서(R2 이벤트 + Queues/Workers) 구성 요소가 늘어난다.

**변환 동시성**: 같은 워커 안 영상 전용 스레드(채택, 사용자) / 스레드 하나 + 영상 우선순위 낮춤 / 영상 전용 컨테이너. 우선순위만으로는 돌고 있는 영상이 격리를 수 분 막고, 별도 컨테이너는 JVM 하나(약 300MB)가 더 든다.

**데이터 모델**: 기존 `POST_MEDIA` 확장 + `lane` 컬럼(채택, 사용자) / 새 대상 종류 `POST_VIDEO` / `post_videos` 표. 같은 표 id에 대상 종류를 둘로 나누면 `cancelQueued` 같은 곳에서 하나만 빠뜨려도 숨긴 영상 변환이 취소되지 않는다. 별도 표는 순서·공개 판정이 두 표에 걸친다.

**앱 압축 라이브러리**: 5장 표.

## 15. 빌더에게 맡기는 것

- 화면 시각 디자인과 애니메이션(디자인 스킬, Reanimated로 `transform`·`opacity`만, reduced motion 지키기): 작성 화면의 영상 칸(길이 표시, 압축 진행), 소리 버튼, 재생 아이콘, 포스터 → 영상 전환.
- `VideoTranscoder` 클래스 구성과 ffmpeg 인자 세부(위 값 안에서), 포스터 시점 세부.
- 사진 업로드도 `expo-file-system` 업로드로 바꿀지.
- 설정 이름(`app.worker.*`), 루프 두 개를 한 클래스로 둘지 나눌지.
- 하루 상한을 셀 쿼리와 인덱스.
- Android `surfaceType` 최종값.

## 16. 배포 뒤 확인 목록

- NAS: 배포 전에 NAS의 deploy 환경변수 파일에 `DRI_RENDER_GID`·`MEDIA_WORK_HOST_DIR`를 넣고, 작업 폴더를 만들어 10001:10001 소유로 둔다(없으면 배포 사전 점검에서 실패).
- NAS: 워커 컨테이너에서 `vainfo`가 `VAProfileH264Main` 인코드를 보이는지, 워커 기동 로그의 VAAPI 판정, 3분 세로 영상 3개짜리 글의 처리 시간·`docker stats` 최대 메모리·회전·소리를 확인하고 7장과 `deploy/README.md` 6장에 적는다.
- 색: iPhone HDR 영상은 앱 압축 뒤 8-bit H.264인데 BT.2020/HLG 색 태그가 남는다. 변환본의 색 태그와 화면 색(바램)을 실기기 영상으로 보고, 필요하면 `VideoTranscoder`에서 bt709로 태그하거나 톤 매핑한다.
- Android 실기기: 10-bit HEVC HDR 영상 압축(에뮬레이터는 Main10 디코더가 없다)과 작성 화면 전체 흐름.
- iOS 실기기: 업로드 바이트 진행 콜백이 오는지, 업로드 중 앱을 내렸다 오면 "중단" 문구로 끝나는지, R2 서명(`Content-Length`)이 맞는지(맞으면 이월 메모를 고친다).
- 피드: 탭 복귀 등으로 다시 붙은 `VideoView`에서 `onFirstFrameRender`가 다시 와 영상이 보이는지(투명하게 남지 않는지), Android 재생 중 영상 위 스크롤 감각, iOS 두 번 탭 좋아요.
- 상세: Android에서 장 넘기기, 셀룰러에서 자동 재생 차단.
