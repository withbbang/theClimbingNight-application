/**
 * 사진 파일을 sRGB 값으로 바꾸고(필터가 있으면 sRGB 값에 색 행렬을 건다) 색 프로필 없는 JPEG로 쓴다.
 * Skia로 그리고 인코딩하는 부분만 둔다(네이티브라 단위 테스트는 mock).
 *
 * 왜 바꾸는가: iOS 사진은 Display P3·Adobe RGB 프로필을 달고 오고, `expo-image-manipulator`도 P3 프로필 JPEG를 낸다.
 * 워커(ffmpeg)는 프로필을 지우기만 하고 값은 바꾸지 않아, 피드는 그 값을 sRGB로 읽어 색이 빠져 보인다.
 * 그래서 올릴 파일과 편집 화면 미리보기 판을 모두 여기서 sRGB 값으로 만든다. 미리보기 `<Canvas colorSpace="srgb">`도
 * 색 공간 없이 값을 그대로 그리므로, 같은 값에 같은 행렬이 걸려 편집 화면·저장 파일·피드 색이 같다.
 */
import { File, Paths } from 'expo-file-system';
import {
  ImageFormat,
  Skia,
  type SkColorFilter,
  type SkImage,
} from '@shopify/react-native-skia';

import { P3_TO_SRGB_LINEAR } from '@/lib/photo-filters';

/**
 * `quality`는 1~100. `matrix`가 null이면 sRGB 변환만 한다. 원본과 같은 크기로 그려 새 캐시 파일에 쓴다.
 *
 * 1. Display P3 표면에 그린다. Skia가 파일에 달린 프로필(sRGB·P3·Adobe RGB…)을 P3 값으로 바꾼다.
 * 2. 그 판을 색 공간 없는 표면에 그리며 P3 → sRGB(감마 풀기 → 선형 행렬 → 감마), 그다음 필터 행렬을 건다.
 *    색 공간 없는 표면은 값을 바꾸지 않으므로 행렬이 sRGB 값에 걸리고, 인코딩한 JPEG에도 프로필이 붙지 않는다.
 * P3 표면을 못 만들면 1을 건너뛰고 값을 그대로 둔다(미리보기 판도 같은 길로 만들어져 서로 같다).
 */
export async function writeSrgbJpeg(
  sourceUri: string,
  matrix: number[] | null,
  quality: number,
): Promise<{ uri: string; width: number; height: number }> {
  const data = await Skia.Data.fromURI(sourceUri);
  const image = Skia.Image.MakeImageFromEncoded(data);
  if (!image) {
    data.dispose();
    throw new Error('Skia 이미지 디코딩 실패');
  }
  const width = image.width();
  const height = image.height();
  const disposables: { dispose(): void }[] = [data, image];
  try {
    let source: SkImage = image;
    const filters: SkColorFilter[] = [];
    const wide = Skia.Surface.MakeOffscreen(width, height, { colorSpace: 'display-p3' });
    if (wide) {
      disposables.push(wide);
      const plain = Skia.Paint();
      disposables.push(plain);
      wide.getCanvas().drawImage(image, 0, 0, plain);
      wide.flush();
      source = wide.makeImageSnapshot();
      disposables.push(source);
      filters.push(
        Skia.ColorFilter.MakeSRGBToLinearGamma(),
        Skia.ColorFilter.MakeMatrix([...P3_TO_SRGB_LINEAR]),
        Skia.ColorFilter.MakeLinearToSRGBGamma(),
      );
    }
    if (matrix) filters.push(Skia.ColorFilter.MakeMatrix(matrix));
    disposables.push(...filters);

    const gpuSurface = Skia.Surface.MakeOffscreen(width, height);
    const surface = gpuSurface ?? Skia.Surface.Make(width, height);
    const gpuOutput = gpuSurface !== null;
    if (!surface) throw new Error('Skia 표면 생성 실패');
    disposables.push(surface);
    const paint = Skia.Paint();
    disposables.push(paint);
    // 앞에서부터 차례로 적용되게 감싼다: compose(outer, inner)는 inner 다음 outer.
    let filter: SkColorFilter | null = null;
    for (const next of filters) {
      if (filter) {
        filter = Skia.ColorFilter.MakeCompose(next, filter);
        disposables.push(filter);
      } else {
        filter = next;
      }
    }
    if (filter) paint.setColorFilter(filter);
    // GPU 텍스처 스냅샷을 CPU(래스터) 캔버스에 그리면 빈 그림이 나올 수 있어 CPU 표면이면 텍스처 없는 이미지로 바꾼다.
    let drawn: SkImage = source;
    if (source !== image && !gpuOutput) {
      const flat = source.makeNonTextureImage();
      if (flat) {
        disposables.push(flat);
        drawn = flat;
      }
    }
    surface.getCanvas().drawImage(drawn, 0, 0, paint);
    surface.flush();
    const result = surface.makeImageSnapshot();
    disposables.push(result);
    const bytes = result.encodeToBytes(ImageFormat.JPEG, quality);
    if (!bytes || bytes.length === 0) throw new Error('Skia JPEG 인코딩 실패');
    const file = new File(Paths.cache, `srgb-${Date.now()}-${Math.round(Math.random() * 1e6)}.jpg`);
    await file.write(bytes);
    return { uri: file.uri, width, height };
  } finally {
    // 만든 순서의 반대로 놓는다.
    for (const item of disposables.reverse()) item.dispose();
  }
}
