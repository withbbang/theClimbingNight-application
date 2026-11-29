/**
 * 사진 파일에 색 행렬 필터를 입혀 JPEG 파일로 쓴다. Skia로 그리고 인코딩하는 부분만 둔다(네이티브라 단위 테스트는 mock).
 * 필터 없음·세기 0은 호출하지 않는다(`filterMatrix`가 null).
 */
import { File, Paths } from 'expo-file-system';
import { ImageFormat, Skia, type SkImage } from '@shopify/react-native-skia';

/** `quality`는 1~100. 원본과 같은 크기로 그려 새 캐시 파일에 쓴다. */
export async function applyFilter(
  sourceUri: string,
  matrix: number[],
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
  const surface = Skia.Surface.MakeOffscreen(width, height);
  const paint = Skia.Paint();
  const colorFilter = Skia.ColorFilter.MakeMatrix(matrix);
  let filtered: SkImage | null = null;
  try {
    if (!surface) throw new Error('Skia 표면 생성 실패');
    paint.setColorFilter(colorFilter);
    surface.getCanvas().drawImage(image, 0, 0, paint);
    surface.flush();
    filtered = surface.makeImageSnapshot();
    const bytes = filtered.encodeToBytes(ImageFormat.JPEG, quality);
    const file = new File(Paths.cache, `filtered-${Date.now()}-${Math.round(Math.random() * 1e6)}.jpg`);
    await file.write(bytes);
    return { uri: file.uri, width, height };
  } finally {
    filtered?.dispose();
    colorFilter.dispose();
    paint.dispose();
    surface?.dispose();
    image.dispose();
    data.dispose();
  }
}
