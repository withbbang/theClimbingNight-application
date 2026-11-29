# 2단계-05 이미지 편집 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 게시물 작성 화면에서 고른 사진을 게시물 하나의 비율(원본·1:1·4:5)로 자르고, 사진마다 필터와 강도를 골라, 편집 화면에서 본 그대로 피드에 올라가게 한다.

**Architecture:**
- 작성 화면 상태를 `PreparedMedia[]`에서 `PostDraft`(항목 `MediaDraft[]` + 비율 선택 하나)로 넓힌다. 상태 변경 규칙(빼기·비율 바꾸기·영상 준비 끝/실패·편집 결과 반영)은 `lib/post-draft.ts`의 순수 함수로 두고 테스트한다.
- 편집 화면은 라우트가 아니라 작성 화면 안의 전체 화면 `Modal` 컴포넌트(`components/feed/PhotoEditor.tsx`)다. 작성 화면 상태를 라우트 사이로 넘기지 않고, 뒤로 가기(취소)는 편집 화면의 로컬 사본을 버리는 것으로 끝난다.
- 자르기 값은 원본에 대한 정규화 값(`centerX`·`centerY`·`zoom`)으로 들고, 처리할 때 디코딩한 크기로 픽셀 사각형을 계산한다(`lib/photo-crop.ts`).
- 필터는 Skia 4×5 색 행렬. 미리보기(`<ColorMatrix>`)와 저장(오프스크린 표면 + 같은 행렬)이 `lib/photo-filters.ts`의 같은 `filterMatrix()`를 쓴다.
- 처리: `expo-image-manipulator`로 디코딩(긴 변 4096 이하) → 자르기 → 긴 변 2048 → (필터 있으면) Skia로 색 행렬 그려 JPEG 인코딩 → `PreparedPhoto`. 업로드(`upload-media`)·API는 그대로.

**Tech Stack:** Expo SDK 58, RN 0.88.1, Reanimated 4.7.1, react-native-gesture-handler 3.3.0, `expo-image-manipulator` ~58.0.16, `expo-file-system` ~58.0.15. 새로 넣음: `@shopify/react-native-skia`(`pnpm expo install`이 고르는 버전).

**Spec:** `docs/superpowers/specs/2026-11-29-phase2-image-edit-design.md` (상위: `2026-11-26-phase2-feed-design.md`). 규약은 `.claude/rules/{mobile,testing}.md`.

**이 계획에 없는 것:** 영상 편집, 회전·뒤집기·개별 조정 슬라이더, 스티커·글자, 올린 게시물 사진 다시 편집, 순서 바꾸기, 프로필 사진 필터, API·워커·웹 변경.

## 작업 방식

- 브랜치 `feat/image-edit`(`dev`에서 땀, 이미 있음). 첫 커밋은 설계 문서와 이 계획(`Docs : 이미지 편집 설계와 구현 계획 추가`). 커밋은 사용자가 요청할 때만 한다.
- 커밋 전에 `.gitmessage.txt`를 읽는다. 형식 `Type(scope) : 제목`(50자 이내). 끝에 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. 서브에이전트에 맡길 때도 이 이름 그대로.
- 코드 태스크 순서: 실패하는 테스트 → 실패 확인 → 구현 → `apps/mobile`에서 `pnpm lint`·`pnpm typecheck`·`pnpm test` → 커밋.
- 모르는 Skia API는 추측하지 않는다. 설치된 `node_modules/@shopify/react-native-skia`의 타입을 읽고 쓴다(아래 이름은 v2 기준이며, 다르면 설치된 이름을 따르고 Interfaces는 그대로 지킨다).
- 화면 태스크(4·5)는 frontend-design, ui-ux-pro-max(design·brand), taste-skill(taste-skill·redesign-skill)을 쓴다. 애니메이션은 Reanimated로 `transform`·`opacity`만, `useReducedMotion`이면 끝 상태. 색은 `useTheme`, 아이콘은 `phosphor-react-native/src/icons/<이름>` 하나씩.
- 앱 실행 확인은 따로 띄운 시뮬레이터·에뮬레이터, 개발 서버 8090, `CI=1` 금지, iOS 빌드에 `CODE_SIGNING_ALLOWED=NO` 금지. 끝나면 모두 끄고 새로 만든 시뮬레이터는 지운다(`CLAUDE.local.md`). Skia가 네이티브라 development build를 다시 만든다.
- 리뷰 강도는 `medium`을 제안한다(작성 화면 상태 모델을 통째로 바꾸고 네이티브 의존성이 들어간다). 실행 전에 승인받는다.

## 설계 문서와 달라지는 점 (계획에서 정함)

- **편집 화면은 라우트가 아닌 `Modal`:** 설계 10장의 `app/posts/new/edit.tsx` 대신. 상태를 라우트 사이로 넘길 전역 저장소가 앱에 없고, 취소 = 로컬 사본 버리기로 단순해진다. `architecture.md` 화면 표는 바꾸지 않는다(새 라우트 없음).
- **고를 때 미리보기 판을 만든다:** 고른 사진마다 `expo-image-manipulator`로 긴 변 1080px JPEG 미리보기를 바로 만든다(`loadPhotoDraft`). 이 판의 크기가 방향(EXIF)을 맞춘 크기라, "원본" 비율·자르기 계산에 `ImagePickerAsset.width/height`(Android에서 방향 전 크기일 수 있음) 대신 쓴다. 사진당 수백 ms라 "준비 중" 진행률 안에서 한다.
- **영상 자리 표시:** 섞어 고르면 영상은 고른 자리에 `pending` 항목으로 먼저 들어가고(타일은 기존 `PulseHolds` 바탕), 압축이 끝나면 `PreparedVideo`로 바뀌고 실패하면 빠진다. 그래서 고른 순서와 "첫 장이 영상인지"가 고른 직후 정해진다. 대기 중 영상의 비율은 `asset.width/height`, 준비가 끝나면 `PreparedVideo.width/height`로 다시 계산한다(달라지면 첫 장 변경 규칙).
- **처리 시점:** [완료] 뒤 처리는 영상 준비가 도는 중이면 그 뒤로 미룬다(한 번에 하나만 디코딩해 메모리를 지킨다). [올리기]는 남은 처리부터 한다.
- **처리 디코딩 상한:** 긴 변 4096px로 디코딩한 뒤 자른다. 4배 확대면 잘린 판이 2048보다 작을 수 있고, 그때는 키우지 않는다.

## Global Constraints

- 비율 값: `'1:1'` = 1, `'4:5'` = 0.8, `'original'` = 첫 항목 `width/height`를 `MIN_RATIO` 0.8 ~ `MAX_RATIO` 1.91로 맞춘 값, 항목이 없거나 크기가 0이면 1. 기본 선택 `'original'`.
- 첫 항목이 영상(`pending` 포함)이면 `'original'`만 고를 수 있다. 문구: "첫 장이 영상이면 원본 비율만 쓸 수 있어요".
- 첫 장 변경 알림 문구: "첫 장이 바뀌어 자르기를 다시 맞췄어요".
- 자르기: `zoom` 1~4, 1은 고른 비율 틀을 사진이 꽉 채우는 가장 큰 사각형. 틀 밖으로 빈 곳이 생기지 않게 중심을 맞춘다.
- 필터 강도 0~100(정수), 기본 100. 강도 0은 필터 없음과 같은 결과.
- 미리보기 판 긴 변 1080px, 저장 긴 변 2048px(키우지 않음), JPEG 0.85, 15MB 넘으면 0.7 한 번 더. 사진 한 장 최대 15,728,640바이트(기존 `MAX_PHOTO_BYTES`).
- 한 게시물 미디어 10개, 영상 3개 그대로.
- 기존 문구(`PICK_FAILED`, `INTERRUPTED`, `PhotoError` 문구들)는 그대로 쓴다.

## Review Focus

1. **편집 화면이 열린 채 영상 압축이 실패해 첫 장이 바뀜** — 편집 화면을 닫을 때 바뀐 첫 장 기준으로 비율을 다시 정하고 알림을 보여야 한다. 편집 결과가 오래된 비율로 반영되면 안 된다. → Task 3 `applyEditorResult` 테스트, Task 5 화면 테스트.
2. **처리 중 화면을 떠남** — 처리 중인 사진의 임시 파일(미리보기·중간 JPEG·결과)이 남지 않고, 떠난 뒤 상태 갱신이 없어야 한다. → Task 5.
3. **세로로 긴 첫 장(파노라마 세로, 비율 0.3)과 가로 파노라마(4.0)** — "원본"이 0.8·1.91로 맞춰지고 자르기 사각형이 원본 안에 있어야 한다. → Task 1 테스트.
4. **아주 작은 사진(300×200)에 4배 확대** — 사각형 너비·높이가 1px 이상 정수이고 원본 밖으로 나가지 않아야 한다. 키우지 않는다. → Task 1·2 테스트.
5. **필터 강도 0과 필터 없음** — 강도 0이면 Skia 경로를 타지 않고 필터 없음과 같은 저장 경로여야 한다(불필요한 재인코딩 없음). → Task 2 테스트.

---

### Task 1: Skia 설치·테스트 목, 비율·자르기 계산

**Files:**
- Modify: `apps/mobile/package.json`, `pnpm-lock.yaml` (`pnpm expo install @shopify/react-native-skia`)
- Modify: `apps/mobile/jest.setup.ts` (Skia 기본 목)
- Create: `apps/mobile/lib/media-ratio.ts`
- Modify: `apps/mobile/components/feed/MediaCarousel.tsx` (`MIN_RATIO`·`MAX_RATIO`·`mediaRatio`를 `lib/media-ratio.ts`에서 가져옴)
- Create: `apps/mobile/lib/photo-crop.ts`
- Test: `apps/mobile/lib/__tests__/media-ratio.test.ts`, `apps/mobile/lib/__tests__/photo-crop.test.ts`

**Interfaces:**
- Produces:
  - `media-ratio.ts`: `MIN_RATIO = 0.8`, `MAX_RATIO = 1.91`, `clampRatio(width: number, height: number): number`(0 이하면 1), `type RatioChoice = 'original' | '1:1' | '4:5'`, `resolveRatio(choice: RatioChoice, first: { width: number; height: number } | undefined): number`, `ratioChoices(firstIsVideo: boolean): RatioChoice[]`(영상이면 `['original']`, 아니면 `['original', '1:1', '4:5']`). `mediaRatio(first)`는 `clampRatio`로 다시 쓴다(동작 그대로).
  - `photo-crop.ts`: `interface Crop { centerX: number; centerY: number; zoom: number }`(중심은 원본 기준 0~1), `CENTERED: Crop = { centerX: 0.5, centerY: 0.5, zoom: 1 }`, `MAX_ZOOM = 4`, `clampCrop(size: Size, ratio: number, crop: Crop): Crop`, `cropRect(size: Size, ratio: number, crop: Crop): { originX: number; originY: number; width: number; height: number }`(정수 픽셀, `type Size = { width: number; height: number }`).

- [ ] **Step 1: Skia 설치와 목**

`apps/mobile`에서 `pnpm expo install @shopify/react-native-skia`. 설치된 버전과 peer 요구(Reanimated·RN)를 `package.json`·설치 로그로 확인하고 맞지 않으면 멈추고 알린다. `jest.setup.ts`에 `jest.mock('@shopify/react-native-skia', ...)` 기본값을 둔다: `Canvas`·`Image`·`ColorMatrix`·`Group`은 `View`/`null`을 그리는 컴포넌트, `Skia`·`useImage`·`ImageFormat`은 `jest.fn` 스텁. (실제 Skia의 jest 설정은 CanvasKit wasm을 불러와 무겁다.)

- [ ] **Step 2: 실패하는 테스트 작성**

`media-ratio.test.ts`:
- `it('clamps a tall first photo to 0.8')`: `resolveRatio('original', { width: 300, height: 1000 })` → `0.8`
- `it('clamps a wide panorama to 1.91')`: `{ width: 4000, height: 1000 }` → `1.91`
- `it('uses the first item ratio inside the range')`: `{ width: 4000, height: 3000 }` → `4000 / 3000`
- `it('falls back to square without a first item')`: `resolveRatio('original', undefined)` → `1`, `{ width: 0, height: 10 }` → `1`
- `it('returns fixed values for 1:1 and 4:5')`: `1`, `0.8`
- `it('offers only original when the first item is a video')`: `ratioChoices(true)` → `['original']`

`photo-crop.test.ts` (크기 4000×3000, 비율 1):
- `it('takes the largest centered square at zoom 1')`: `cropRect(size, 1, CENTERED)` → `{ originX: 500, originY: 0, width: 3000, height: 3000 }`
- `it('shrinks the rect by the zoom')`: zoom 2 → `width: 1500, height: 1500`, 가운데
- `it('pulls the center back so the rect stays inside')`: `clampCrop(size, 1, { centerX: 0, centerY: 0, zoom: 1 })` → `centerX: 0.375, centerY: 0.5`
- `it('keeps a 4:5 rect inside a wide photo')`: 비율 0.8 → `height: 3000, width: 2400`, `originX: 800`
- `it('keeps a tiny photo at 4x zoom inside and at least 1px')`: 300×200, 비율 1, zoom 4 → `width: 50, height: 50`, 원본 안
- `it('clamps zoom to 1..4')`: zoom 0.5 → 1, zoom 9 → 4

- [ ] **Step 3: 실패 확인**

Run: `pnpm test -- media-ratio photo-crop`
Expected: FAIL (모듈 없음)

- [ ] **Step 4: 구현**

`cropRect`: zoom 1 사각형 = 원본 안 비율 `ratio`의 가장 큰 사각형, zoom으로 나눈 뒤 `clampCrop`의 중심에 둔다. 반올림 뒤 `originX + width <= size.width`(세로도)를 지킨다. `MediaCarousel`은 import만 바꾸고 기존 테스트가 그대로 통과해야 한다.

- [ ] **Step 5: 통과 확인**

Run: `pnpm lint && pnpm typecheck && pnpm test`
Expected: 모두 PASS (`MediaCarousel.test.tsx` 포함)

- [ ] **Step 6: 커밋**

`Feat(mobile) : 사진 비율·자르기 계산과 Skia 추가`

---

### Task 2: 필터 정의와 사진 처리

**Files:**
- Create: `apps/mobile/lib/photo-filters.ts`
- Create: `apps/mobile/lib/apply-filter.ts` (Skia로 그리고 인코딩해 파일로 쓰는 부분만)
- Modify: `apps/mobile/lib/upload-photos.ts` (`loadPhotoDraft`, `prepareEditedPhoto`, 저장·재시도 공통화)
- Test: `apps/mobile/lib/__tests__/photo-filters.test.ts`, `apps/mobile/lib/__tests__/upload-photos.test.ts`(확장)

**Interfaces:**
- Consumes: Task 1 `Crop`, `cropRect`, `Size`.
- Produces:
  - `photo-filters.ts`: `type FilterId = string`(정의 목록의 id), `interface PhotoFilter { id: FilterId; label: string; matrix: readonly number[] }`(길이 20), `FILTERS: readonly PhotoFilter[]`(8개 안팎, "없음" 제외, 이름 한국어), `interface FilterChoice { id: FilterId; strength: number }`, `filterMatrix(choice: FilterChoice | null): number[] | null`(없음·강도 0이면 `null`), `IDENTITY: readonly number[]`.
  - `apply-filter.ts`: `applyFilter(sourceUri: string, matrix: number[], quality: number): Promise<{ uri: string; width: number; height: number }>`.
  - `upload-photos.ts`:
    - `interface PhotoSource { uri: string; previewUri: string; width: number; height: number }`(크기는 미리보기 판의 방향 맞춘 크기)
    - `loadPhotoDraft(asset: ImagePickerAsset): Promise<PhotoSource>` — 긴 변 1080 JPEG 0.85 미리보기를 만든다. 실패·빈 파일은 `PhotoError`(기존 "불러오지 못했어요" 문구).
    - `prepareEditedPhoto(source: PhotoSource, ratio: number, crop: Crop, filter: FilterChoice | null): Promise<PreparedPhoto>`
    - 기존 `preparePhoto`는 프로필 등 다른 호출이 없으면 지운다(Task 5가 작성 화면에서 바꾼 뒤). 이 태스크에서는 남겨 둔다.

- [ ] **Step 1: 실패하는 테스트 작성**

`photo-filters.test.ts`:
- `it('returns null for no filter and for strength 0')`
- `it('returns the filter matrix at strength 100')`
- `it('blends halfway to identity at strength 50')`: 각 원소 = `(IDENTITY[i] + matrix[i]) / 2`
- `it('defines every filter with 20 numbers and a unique id')`

`upload-photos.test.ts` 추가(기존 `fakeManipulator`를 crop·resize 체인을 기록하도록 넓힌다. `apply-filter`는 `jest.mock`):
- `it('crops in decoded pixels and resizes to 2048 on the long side')`: 원본 6000×4000, 4096으로 디코딩(→4096×2731), 비율 1, `CENTERED` → `crop`이 `cropRect({4096, 2731}, 1, CENTERED)`, `resize`가 긴 변 2048
- `it('does not upscale a crop smaller than 2048')`: 300×200, zoom 4 → `resize` 호출 없음
- `it('saves without Skia when there is no filter or strength is 0')`: `applyFilter` 호출 없음, `saveAsync({ compress: 0.85, format: JPEG })`
- `it('runs the filter on the cropped image and returns its size and bytes')`: `applyFilter(임시 uri, filterMatrix(...), 85)`, 결과 `PreparedPhoto.width/height/byteSize`가 필터 결과 기준
- `it('retries the filtered photo at 0.7 when it is over 15MB')`
- `it('builds a 1080 preview with the oriented size')`: `loadPhotoDraft`가 `manipulate(uri, { maxWidth: 1080, maxHeight: 1080 })`, 결과 크기 = 저장된 판 크기
- `it('releases every native image even when saving fails')`

- [ ] **Step 2: 실패 확인**

Run: `pnpm test -- photo-filters upload-photos`
Expected: FAIL

- [ ] **Step 3: 구현**

- `prepareEditedPhoto`: `manipulate(source.uri, { maxWidth: 4096, maxHeight: 4096 }).renderAsync()` → 그 `ImageRef` 크기로 `cropRect` → `manipulate(ref).crop(rect)`(+ 긴 변이 2048을 넘으면 `.resize`) → `renderAsync`. 필터 없으면 기존 0.85/0.7 저장 루프. 필터 있으면 중간 JPEG(`compress: 1`)로 저장 → `applyFilter(중간, matrix, 85/70)` → 크기 확인 → 중간 파일 삭제. 모든 `ImageRef`·컨텍스트는 `finally`에서 `release()`.
- `applyFilter`: `Skia.Data.fromURI` → `Skia.Image.MakeImageFromEncoded` → 같은 크기 오프스크린 표면에 `Skia.ColorFilter.MakeMatrix(matrix)` 페인트로 그림 → `makeImageSnapshot().encodeToBytes(ImageFormat.JPEG, quality)` → `expo-file-system`의 `File`(`Paths.cache`)에 쓴다. Skia 객체는 끝나면 `dispose()`(설치 버전 API 확인).
- `FILTERS`의 이름·값은 만드는 사람이 정한다(설계 14장). 벽 사진(색 홀드·조명)에 어울리게, 흑백 하나 이상 포함.

- [ ] **Step 4: 통과 확인**

Run: `pnpm lint && pnpm typecheck && pnpm test`
Expected: PASS

- [ ] **Step 5: 커밋**

`Feat(mobile) : 사진 필터와 자르기 처리 추가`

---

### Task 3: 작성 화면 상태 규칙

**Files:**
- Create: `apps/mobile/lib/post-draft.ts`
- Test: `apps/mobile/lib/__tests__/post-draft.test.ts`

**Interfaces:**
- Consumes: Task 1 `RatioChoice`, `resolveRatio`, `ratioChoices`, `Crop`, `CENTERED`; Task 2 `PhotoSource`, `FilterChoice`; 기존 `PreparedPhoto`, `PreparedVideo`.
- Produces:
  ```ts
  interface PhotoDraft { kind: 'photo'; id: string; source: PhotoSource; crop: Crop; filter: FilterChoice | null; prepared: PreparedPhoto | null }
  interface PendingVideo { kind: 'pending-video'; id: string; width: number; height: number }
  interface VideoDraft { kind: 'video'; id: string; video: PreparedVideo }
  type MediaDraft = PhotoDraft | PendingVideo | VideoDraft
  interface PostDraft { items: MediaDraft[]; ratio: RatioChoice }
  interface DraftChange { draft: PostDraft; cropsReset: boolean }
  ```
  - `draftRatio(draft: PostDraft): number`, `firstIsVideo(draft: PostDraft): boolean`
  - `removeItem(draft, id): DraftChange`
  - `setRatio(draft, ratio): PostDraft` (모든 사진 `crop = CENTERED`, `prepared = null`, 필터 유지. 고를 수 없는 비율이면 그대로)
  - `resolveVideo(draft, id, video: PreparedVideo): DraftChange`, `dropVideo(draft, id): DraftChange`
  - `applyEditorResult(draft, photos: PhotoDraft[], ratio: RatioChoice): DraftChange` (편집 화면이 돌려준 사진들을 id로 반영. 바뀐 사진은 `prepared = null`. 그 사이 첫 장이 바뀌었으면 첫 장 변경 규칙 적용)
  - `needsProcessing(draft): PhotoDraft[]`, `toPreparedMedia(draft): PreparedMedia[] | null`(처리 안 된 사진·대기 영상이 있으면 `null`)
  - 첫 장 변경 규칙(내부): 첫 항목이 영상이 되면 `ratio = 'original'`. 비율이 `'original'`이고 `draftRatio`가 이전과 다르면 모든 사진 `crop = CENTERED`, `prepared = null`, `cropsReset = true`. 1:1·4:5에서는 유지.

- [ ] **Step 1: 실패하는 테스트 작성**

- `it('resets crops and prepared photos when removing the first photo changes the original ratio')` → `cropsReset: true`
- `it('keeps crops when the removed first photo had the same ratio as the next')` → `cropsReset: false`
- `it('keeps crops in 1:1 when the first photo changes')`
- `it('falls back to original and resets when a video becomes first')`: 비율 `'4:5'`, 앞 사진 빼서 첫 항목이 `pending-video` → `ratio: 'original'`, `cropsReset: true`
- `it('recomputes the ratio when a pending first video resolves with another size')`
- `it('drops a failed video and applies the first-item rule')`
- `it('resets every crop but keeps filters when the ratio changes')`
- `it('ignores a ratio that the first video does not allow')`
- `it('applies editor photos and clears prepared only for the changed ones')`
- `it('applies the first-item rule when the first item changed while the editor was open')` (Review Focus 1)
- `it('returns null from toPreparedMedia while a photo is unprocessed or a video is pending')`

- [ ] **Step 2: 실패 확인** — Run: `pnpm test -- post-draft` / Expected: FAIL

- [ ] **Step 3: 구현** — 순수 함수, 입력을 고치지 않는다.

- [ ] **Step 4: 통과 확인** — Run: `pnpm lint && pnpm typecheck && pnpm test` / Expected: PASS

- [ ] **Step 5: 커밋** — `Feat(mobile) : 게시물 작성 상태 규칙 추가`

---

### Task 4: 편집 화면 컴포넌트

**Files:**
- Create: `apps/mobile/components/feed/PhotoEditor.tsx` (Modal 껍데기·장 넘기기·버튼)
- Create: `apps/mobile/components/feed/CropFrame.tsx` (Skia 미리보기 + 끌기·확대 제스처)
- Create: `apps/mobile/components/feed/FilterStrip.tsx` (필터 줄·강도)
- Test: `apps/mobile/components/feed/__tests__/PhotoEditor.test.tsx`

**Interfaces:**
- Consumes: Task 1 `ratioChoices`, `resolveRatio`, `clampCrop`, `MAX_ZOOM`; Task 2 `FILTERS`, `filterMatrix`; Task 3 `PhotoDraft`, `RatioChoice`, `setRatio` 규칙(편집 화면 안 사본에도 같은 규칙: 비율 바꾸면 자르기 초기화).
- Produces:
  ```ts
  interface PhotoEditorProps {
    visible: boolean
    photos: PhotoDraft[]        // 사진만, 순서대로
    ratio: RatioChoice
    firstIsVideo: boolean
    firstSize: Size | undefined // "원본" 계산용 첫 항목 크기
    startId: string             // 처음 보일 사진
    onDone: (photos: PhotoDraft[], ratio: RatioChoice) => void
    onCancel: () => void
  }
  ```

화면 구성은 설계 5장. 정할 값: 위 막대 ✕(취소, 접근성 이름 "편집 취소")·"n/m"·완료(버튼 "완료"), 비율은 `Segments`(라벨 "원본" "1:1" "4:5", 첫 장 영상이면 1:1·4:5 비활성 + 문구), 필터 줄 첫 칸 "없음", 강도 슬라이더(접근성 `adjustable`, 값 "80%"), 버튼 "모든 사진에 적용". 자르기 제스처는 `Gesture.Simultaneous(Pan, Pinch)`, 놓으면 `clampCrop` 값으로 `withSpring`, 두 번 탭 → `zoom: 1`, 꾹 누르기 → 필터 없이 보기. 틀 밖 좌우 스와이프·점으로 장 넘기기. 미리보기는 지금 장과 양옆만 Skia 이미지로 들고(`useImage(previewUri)`), 필터 줄 썸네일은 지금 장 미리보기 하나를 칸마다 `<ColorMatrix>`로 그린다. 하드웨어 뒤로 가기(`onRequestClose`)는 취소.

- [ ] **Step 1: 실패하는 테스트 작성** (Skia·제스처는 목. 제스처 자체는 수동 확인)
- `it('shows the position among photos only')`: 사진 3장 → "1/3"
- `it('disables 1:1 and 4:5 and explains why when the first item is a video')`
- `it('resets crops but keeps filters when another ratio is picked')` → `onDone`으로 확인
- `it('copies the current filter and strength to every photo')`: 자르기는 그대로
- `it('hides the strength control when no filter is picked')`
- `it('returns the edited photos and ratio on done')`
- `it('calls onCancel and returns nothing on close and on hardware back')`
- `it('starts at the photo given by startId')`

- [ ] **Step 2: 실패 확인** — Run: `pnpm test -- PhotoEditor` / Expected: FAIL

- [ ] **Step 3: 구현** — 위 Interfaces와 디자인 스킬. 편집은 `photos`의 로컬 사본에서 하고 `onDone`에서만 내보낸다.

- [ ] **Step 4: 통과 확인** — Run: `pnpm lint && pnpm typecheck && pnpm test` / Expected: PASS

- [ ] **Step 5: 커밋** — `Feat(mobile) : 사진 편집 화면 추가`

---

### Task 5: 작성 화면 연결

**Files:**
- Modify: `apps/mobile/app/posts/new.tsx`
- Modify: `apps/mobile/components/feed/MediaPickerStrip.tsx` (`MediaDraft[]`를 받음, 사진 눌러 편집, 대기 영상 타일, `key`는 `item.id`)
- Modify: `apps/mobile/lib/upload-photos.ts` (쓰는 곳이 없으면 `preparePhoto` 삭제)
- Test: `apps/mobile/__tests__/post-new.test.tsx`(목을 `loadPhotoDraft`·`prepareEditedPhoto`로 바꾸고 확장)

**Interfaces:**
- Consumes: Task 2 `loadPhotoDraft`, `prepareEditedPhoto`; Task 3 전부; Task 4 `PhotoEditor`; 기존 `useCreatePost().submit(media: PreparedMedia[], body)`.
- Produces: `MediaPickerStrip` props `{ items: MediaDraft[]; max; preparing; locked; onPick; onRemove: (id: string) => void; onEdit: (id: string) => void }`. 사진 타일은 `prepared?.uri ?? source.previewUri`를 `cover`로, 접근성 힌트 "누르면 편집합니다. 길게 누르면 뺍니다."

흐름(설계 4장 + 이 계획의 "달라지는 점"):
1. 고르기 → 사진마다 `loadPhotoDraft`(진행률 "준비 중 i/n"), 영상은 `pending-video`로 고른 자리에. 사진이 하나라도 새로 들어오면 첫 새 사진으로 편집 화면을 연다. 그다음 영상 압축을 고른 순서대로(기존 `prepareOne` 흐름) → `resolveVideo`/`dropVideo`.
2. 편집 [완료] → `applyEditorResult`. 영상 준비가 끝났으면 `needsProcessing`을 한 장씩 `prepareEditedPhoto`(진행률 "사진 처리 중 i/n"), 아니면 준비가 끝난 뒤 이어서.
3. `cropsReset`이면 `Notice`로 "첫 장이 바뀌어 자르기를 다시 맞췄어요"(다음 고르기·빼기·편집 때 지움).
4. [올리기] → 남은 처리 → `toPreparedMedia` → 기존 `create.submit`.
5. 준비·처리 중에는 고르기·빼기·편집 진입·올리기를 막는다(편집 화면이 이미 열려 있으면 편집은 계속할 수 있다).
6. 떠날 때: 기존 영상 취소·정리에 더해, 미리보기·처리 결과 파일을 지우고 처리 루프를 멈춘다. 처리 실패한 사진은 빼고 `PhotoError` 문구.

- [ ] **Step 1: 실패하는 테스트 작성** (기존 사진 테스트는 새 흐름으로 고치고, 영상 테스트는 그대로 통과해야 함)
- `it('opens the editor with the first new photo after picking')`
- `it('opens the editor while a picked video is still compressing')`
- `it('reopens the editor at the photo I tap')`
- `it('processes the edited photos after done and sends them in picked order')`
- `it('discards the edit when I close the editor')`
- `it('processes unprocessed photos before uploading')`
- `it('waits for video compression before processing photos')`
- `it('tells me the crops were reset when removing the first photo changes the ratio')`
- `it('resets to original and tells me when a failed video makes another item first while editing')` (Review Focus 1)
- `it('leaves out a photo that fails to process and says so')`
- `it('blocks picking, removing, editing and uploading while processing')`
- `it('deletes preview and processed files and stops processing when I leave')` (Review Focus 2)

- [ ] **Step 2: 실패 확인** — Run: `pnpm test -- post-new` / Expected: FAIL

- [ ] **Step 3: 구현** — 상태는 `PostDraft` 하나(`useState`)로, 변경은 Task 3 함수로만. 비동기 결과는 `left.current`와 항목 id로 아직 있는지 확인하고 반영한다(빠진 항목의 결과는 파일만 지움).

- [ ] **Step 4: 통과 확인** — Run: `pnpm lint && pnpm typecheck && pnpm test` / Expected: PASS

- [ ] **Step 5: 커밋** — `Feat(mobile) : 게시물 작성에 사진 편집 연결`

---

### Task 6: 기기 확인과 문서

**Files:**
- Modify: `docs/superpowers/specs/2026-11-26-phase2-feed-design.md` (11장 5번에 설계 링크)
- Modify: `docs/architecture.md` (432줄 "라이브러리 세부 선택"에 이미지 편집기 = 직접 만든 화면 + `@shopify/react-native-skia`)
- Modify: `.claude/rules/mobile.md` (필요하면 한 줄: 사진 필터는 `lib/photo-filters.ts`의 `filterMatrix`로만, 미리보기·저장 같은 행렬)
- Modify: `docs/superpowers/specs/2026-11-29-phase2-image-edit-design.md` (편집 화면을 Modal로 한 점 반영)

- [ ] **Step 1: development build 다시 만들기** — iOS 시뮬레이터·Android 에뮬레이터를 새로 띄워 빌드·설치(8090).
- [ ] **Step 2: 확인 목록** (목 API 가능, 업로드 결과 확인은 실제 dev API)
  - 사진 10장 고르기 → 편집 → 처리 중 앱이 죽지 않음(Android 에뮬레이터 메모리 낮게)
  - 끌기·확대·두 번 탭·놓을 때 스프링, 꾹 눌러 비교, 필터 줄 스크롤이 부드러움
  - 1:1·4:5·원본 각각 올린 뒤 피드 카드에서 잘린 범위·색이 편집 화면과 같음
  - 영상 첫 장 + 사진: 비율 버튼 비활성·문구, 압축 중 편집 화면 열림
  - reduce-motion 켜고 애니메이션이 끝 상태
- [ ] **Step 3: 문서 고치기** (위 Files)
- [ ] **Step 4: 정리** — 띄운 기기·개발 서버 끄고 새로 만든 시뮬레이터 지움.
- [ ] **Step 5: 커밋** — `Docs : 이미지 편집 문서 반영`
