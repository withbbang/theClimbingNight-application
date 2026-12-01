/**
 * 고른 사진을 줄여 JPEG로 저장한다. 게시물 사진은 `upload-media`가, 프로필 사진은 `put`으로 R2에 올린다.
 *
 * 규칙 예외: R2 PUT은 우리 API가 아니어서 `apiFetch`를 쓰지 않는다. 앱에서 `fetch`를 직접 부르는 곳은 여기뿐이다.
 * (저장한 파일을 읽는 `fetch(file://…)`도 네트워크 요청이 아니다.) presigned URL 전체는 비밀값이라 오류 메시지·로그에 넣지 않는다.
 */
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { ImagePickerAsset } from 'expo-image-picker';

import { writeSrgbJpeg } from '@/lib/apply-filter';
import { cropRect, type Crop } from '@/lib/photo-crop';
import { filterMatrix, type FilterChoice } from '@/lib/photo-filters';
import type { PostUploadResponse } from '@/types/api/post';

/** 긴 변의 최대 길이. 더 작으면 키우지 않는다. */
export const MAX_LONG_SIDE = 2048;
/** API가 받는 사진 한 장의 최대 크기(15MB). */
export const MAX_PHOTO_BYTES = 15_728_640;
const QUALITY = 0.85;
const FALLBACK_QUALITY = 0.7;

export interface PreparedPhoto {
  kind: 'photo';
  uri: string;
  width: number;
  height: number;
  /** PUT으로 보내는 파일의 실제 크기. presigned URL이 Content-Length로 서명한다. */
  byteSize: number;
  contentType: 'image/jpeg';
}

/** 사용자에게 그대로 보여 줄 수 있는 사진 오류. */
export class PhotoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PhotoError';
  }
}

export async function readFile(uri: string): Promise<Blob> {
  const response = await fetch(uri);
  return response.blob();
}

const LOAD_FAILED = '사진을 불러오지 못했어요. 다른 사진을 골라 주세요.';
/** 자르기 전에 디코딩하는 긴 변. 원본이 이보다 크면 줄여서 메모리를 아낀다. */
const DECODE_LONG_SIDE = 4096;
/** 미리보기 판의 긴 변. */
const PREVIEW_LONG_SIDE = 1080;

type SavedImage = { uri: string; width: number; height: number };

/** 캐시 파일을 지운다. 지우지 못해도 시스템이 정리하니 무시한다. */
export function deleteQuietly(uri: string) {
  try {
    new File(uri).delete();
  } catch {
    // 무시
  }
}

/**
 * 0.85로 저장하고 15MB를 넘으면 0.7로 한 번 더 저장한다. 빈 파일이면 바로 멈춘다.
 * `save`는 품질(0~1)을 받아 파일을 만든다.
 */
export async function saveUnderLimit(save: (quality: number) => Promise<SavedImage>): Promise<PreparedPhoto> {
  for (const quality of [QUALITY, FALLBACK_QUALITY]) {
    const saved = await save(quality);
    const byteSize = (await readFile(saved.uri)).size;
    if (byteSize === 0) {
      // 크기 문제가 아니므로 다시 저장해도 소용없다.
      deleteQuietly(saved.uri);
      throw new PhotoError(LOAD_FAILED);
    }
    if (byteSize > MAX_PHOTO_BYTES) {
      // 다시 저장할 것이므로 한도를 넘은 파일은 지운다.
      deleteQuietly(saved.uri);
      continue;
    }
    return {
      kind: 'photo',
      uri: saved.uri,
      width: saved.width,
      height: saved.height,
      byteSize,
      contentType: 'image/jpeg',
    };
  }
  throw new PhotoError('사진이 너무 커서 올릴 수 없어요. 다른 사진을 골라 주세요.');
}

/** 편집 화면에 올리는 사진. 크기는 미리보기 판의 방향 맞춘 크기다. */
export interface PhotoSource {
  /** 고른 원본. 저장할 때 다시 디코딩한다. */
  uri: string;
  /** 긴 변 1080px, sRGB 값 JPEG. 편집 화면에 보여 준다. */
  previewUri: string;
  width: number;
  height: number;
}

/**
 * 긴 변 1080px, JPEG 0.85 미리보기를 만든다. 실패하거나 빈 파일이면 `PhotoError`.
 * 저장과 같은 `writeSrgbJpeg`로 sRGB 값으로 바꿔 둬야 미리보기 색이 결과와 같다.
 */
export async function loadPhotoDraft(asset: ImagePickerAsset): Promise<PhotoSource> {
  const context = ImageManipulator.manipulate(asset.uri, {
    maxWidth: PREVIEW_LONG_SIDE,
    maxHeight: PREVIEW_LONG_SIDE,
  });
  let intermediateUri: string | null = null;
  try {
    const image = await context.renderAsync();
    try {
      // HEIC 등은 Skia가 못 읽으므로 거의 무손실 JPEG로 한 번 저장한 뒤 바꾼다.
      const intermediate = await image.saveAsync({ compress: 1, format: SaveFormat.JPEG });
      intermediateUri = intermediate.uri;
      const saved = await writeSrgbJpeg(intermediate.uri, null, Math.round(QUALITY * 100));
      if ((await readFile(saved.uri)).size === 0) {
        deleteQuietly(saved.uri);
        throw new PhotoError(LOAD_FAILED);
      }
      return { uri: asset.uri, previewUri: saved.uri, width: saved.width, height: saved.height };
    } finally {
      image.release();
    }
  } catch (error) {
    if (error instanceof PhotoError) throw error;
    throw new PhotoError(LOAD_FAILED);
  } finally {
    context.release();
    if (intermediateUri) deleteQuietly(intermediateUri);
  }
}

/**
 * 원본을 `ratio` 비율로 자르고 긴 변 2048px 이하로 줄여 sRGB 값 JPEG로 저장한다. 필터가 있으면 자른 사진에 건다.
 * 필터가 없어도 `writeSrgbJpeg`를 거친다(워커가 색 프로필을 지우기만 하므로 넓은 색역 사진은 여기서 sRGB로 바꾼다).
 */
export async function prepareEditedPhoto(
  source: PhotoSource,
  ratio: number,
  crop: Crop,
  filter: FilterChoice | null,
): Promise<PreparedPhoto> {
  const matrix = filterMatrix(filter);
  const releasables: { release(): void }[] = [];
  let intermediateUri: string | null = null;
  try {
    // 자를 사각형은 실제로 디코딩된 픽셀 기준이어야 하므로 디코딩한 크기로 계산한다.
    const decodeContext = ImageManipulator.manipulate(source.uri, {
      maxWidth: DECODE_LONG_SIDE,
      maxHeight: DECODE_LONG_SIDE,
    });
    releasables.push(decodeContext);
    const decoded = await decodeContext.renderAsync();
    releasables.push(decoded);
    if (decoded.width <= 0 || decoded.height <= 0) throw new PhotoError(LOAD_FAILED);

    const rect = cropRect({ width: decoded.width, height: decoded.height }, ratio, crop);
    const cropContext = ImageManipulator.manipulate(decoded);
    releasables.push(cropContext);
    cropContext.crop(rect);
    const longSide = Math.max(rect.width, rect.height);
    if (longSide > MAX_LONG_SIDE) {
      // 작게 자른 사진은 키우지 않는다.
      cropContext.resize(rect.width >= rect.height ? { width: MAX_LONG_SIDE } : { height: MAX_LONG_SIDE });
    }
    const edited = await cropContext.renderAsync();
    releasables.push(edited);

    // Skia는 파일을 읽으므로 자른 사진을 거의 무손실로 한 번 저장한 뒤 sRGB로 바꾸고 필터를 건다.
    const intermediate = await edited.saveAsync({ compress: 1, format: SaveFormat.JPEG });
    intermediateUri = intermediate.uri;
    // 디코딩한 큰 비트맵과 manipulator는 Skia 표면과 겹치지 않게 중간 파일을 쓴 직후 놓는다.
    releaseAll(releasables);
    return await saveUnderLimit((compress) => writeSrgbJpeg(intermediate.uri, matrix, Math.round(compress * 100)));
  } finally {
    releaseAll(releasables);
    if (intermediateUri) deleteQuietly(intermediateUri);
  }
}

/**
 * DM으로 보낼 사진. 긴 변 2048px 이하로 디코딩하고, 거의 무손실 중간 JPEG를 sRGB 값 JPEG(0.85, 15MB 넘으면 0.7)로 쓴다.
 * 자르기·필터는 없다. 실패하면 `PhotoError`.
 */
export async function prepareDmPhoto(asset: ImagePickerAsset): Promise<PreparedPhoto> {
  const releasables: { release(): void }[] = [];
  let intermediateUri: string | null = null;
  try {
    let intermediate: SavedImage;
    try {
      const context = ImageManipulator.manipulate(asset.uri, {
        maxWidth: MAX_LONG_SIDE,
        maxHeight: MAX_LONG_SIDE,
      });
      releasables.push(context);
      const image = await context.renderAsync();
      releasables.push(image);
      // HEIC 등은 Skia가 못 읽으므로 거의 무손실 JPEG로 한 번 저장한 뒤 바꾼다.
      intermediate = await image.saveAsync({ compress: 1, format: SaveFormat.JPEG });
      intermediateUri = intermediate.uri;
    } finally {
      // 디코딩한 비트맵은 Skia 표면과 겹치지 않게 중간 파일을 쓴 직후 놓는다.
      releaseAll(releasables);
    }
    const source = intermediate.uri;
    return await saveUnderLimit((quality) => writeSrgbJpeg(source, null, Math.round(quality * 100)));
  } catch (error) {
    if (error instanceof PhotoError) throw error;
    throw new PhotoError(LOAD_FAILED);
  } finally {
    if (intermediateUri) deleteQuietly(intermediateUri);
  }
}

/** 목록의 항목을 모두 놓고 비운다(두 번 놓지 않게). */
function releaseAll(items: { release(): void }[]) {
  for (const item of items.splice(0)) item.release();
}

export async function put(upload: Pick<PostUploadResponse, 'url' | 'headers'>, body: Blob) {
  const response = await fetch(upload.url, { method: 'PUT', headers: upload.headers, body });
  if (!response.ok) {
    throw new Error(`R2 PUT ${response.status}`);
  }
}
