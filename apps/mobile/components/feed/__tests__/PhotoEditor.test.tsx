import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useImage } from '@shopify/react-native-skia';

import { PhotoEditor } from '@/components/feed/PhotoEditor';
import { CENTERED } from '@/lib/photo-crop';
import { FILTERS } from '@/lib/photo-filters';
import type { PhotoDraft } from '@/lib/post-draft';
import type { PreparedPhoto } from '@/lib/upload-photos';

const ZOOMED = { centerX: 0.3, centerY: 0.6, zoom: 2 };

function photo(id: string, extra: Partial<PhotoDraft> = {}): PhotoDraft {
  return {
    kind: 'photo',
    id,
    source: { uri: `file://${id}`, previewUri: `file://${id}-p`, width: 1080, height: 810 },
    crop: ZOOMED,
    filter: null,
    prepared: { kind: 'photo', uri: `file://${id}-done` } as unknown as PreparedPhoto,
    ...extra,
  };
}

const PHOTOS = [photo('a'), photo('b', { filter: { id: 'warm', strength: 50 } }), photo('c')];

const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

async function show(props: Partial<Parameters<typeof PhotoEditor>[0]> = {}) {
  const onDone = jest.fn();
  const onCancel = jest.fn();
  await render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <PhotoEditor
      visible
      photos={PHOTOS}
      ratio="4:5"
      firstIsVideo={false}
      firstSize={{ width: 1080, height: 810 }}
      startId="a"
      onDone={onDone}
      onCancel={onCancel}
      {...props}
      />
    </SafeAreaProvider>,
  );
  return { onDone, onCancel };
}

it('shows the position among photos only', async () => {
  // given / when
  await show();

  // then
  expect(screen.getByText('1/3')).toBeOnTheScreen();
});

it('disables 1:1 and 4:5 and explains why when the first item is a video', async () => {
  // given / when
  await show({ firstIsVideo: true, ratio: 'original' });

  // then
  expect(screen.getByRole('tab', { name: '원본' })).toBeEnabled();
  expect(screen.getByRole('tab', { name: '1:1' })).toBeDisabled();
  expect(screen.getByRole('tab', { name: '4:5' })).toBeDisabled();
  expect(screen.getByText('첫 장이 영상이면 원본 비율만 쓸 수 있어요')).toBeOnTheScreen();
});

it('resets crops but keeps filters when another ratio is picked', async () => {
  // given
  const { onDone } = await show();

  // when
  await fireEvent.press(screen.getByRole('tab', { name: '1:1' }));
  await fireEvent.press(screen.getByRole('button', { name: '완료' }));

  // then
  const [photos, ratio] = onDone.mock.calls[0];
  expect(ratio).toBe('1:1');
  expect(photos.map((p: PhotoDraft) => p.crop)).toEqual([CENTERED, CENTERED, CENTERED]);
  expect(photos.map((p: PhotoDraft) => p.filter)).toEqual([
    null,
    { id: 'warm', strength: 50 },
    null,
  ]);
});

it('copies the current filter and strength to every photo', async () => {
  // given
  const { onDone } = await show();
  await fireEvent.press(screen.getByRole('button', { name: '흑백' }));
  await fireEvent(screen.getByRole('adjustable', { name: '필터 강도' }), 'accessibilityAction', {
    nativeEvent: { actionName: 'decrement' },
  });

  // when
  await fireEvent.press(screen.getByRole('button', { name: '모든 사진에 적용' }));
  await fireEvent.press(screen.getByRole('button', { name: '완료' }));

  // then
  const [photos] = onDone.mock.calls[0];
  expect(photos.map((p: PhotoDraft) => p.filter)).toEqual([
    { id: 'mono', strength: 90 },
    { id: 'mono', strength: 90 },
    { id: 'mono', strength: 90 },
  ]);
  expect(photos.map((p: PhotoDraft) => p.crop)).toEqual([ZOOMED, ZOOMED, ZOOMED]);
});

it('hides the strength control when no filter is picked', async () => {
  // given
  await show();
  expect(screen.queryByRole('adjustable', { name: '필터 강도' })).toBeNull();

  // when
  await fireEvent.press(screen.getByRole('button', { name: '흑백' }));

  // then
  expect(screen.getByRole('adjustable', { name: '필터 강도' })).toHaveAccessibilityValue({
    text: '100%',
  });
  await fireEvent.press(screen.getByRole('button', { name: '없음' }));
  expect(screen.queryByRole('adjustable', { name: '필터 강도' })).toBeNull();
});

it('returns the edited photos and ratio on done', async () => {
  // given
  const { onDone, onCancel } = await show();

  // when
  await fireEvent.press(screen.getByRole('button', { name: '따뜻하게' }));
  await fireEvent.press(screen.getByRole('button', { name: '완료' }));

  // then
  expect(onDone).toHaveBeenCalledWith(
    [{ ...PHOTOS[0], filter: { id: 'warm', strength: 100 } }, PHOTOS[1], PHOTOS[2]],
    '4:5',
  );
  expect(onCancel).not.toHaveBeenCalled();
});

it('calls onCancel and returns nothing on close and on hardware back', async () => {
  // given
  const { onDone, onCancel } = await show();

  // when
  await fireEvent.press(screen.getByRole('button', { name: '편집 취소' }));
  // 하드웨어 뒤로 가기는 역할이 없어 testID로 찾는다.
  await fireEvent(screen.getByTestId('photo-editor'), 'requestClose');

  // then
  expect(onCancel).toHaveBeenCalledTimes(2);
  expect(onDone).not.toHaveBeenCalled();
});

it('starts at the photo given by startId', async () => {
  // given / when
  await show({ startId: 'b' });

  // then
  expect(screen.getByText('2/3')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: '따뜻하게' })).toBeSelected();
});

it('starts over from the given photos when opened again', async () => {
  // given
  const { onDone, onCancel } = await show();
  await fireEvent.press(screen.getByRole('button', { name: '흑백' }));
  const editor = (visible: boolean) => (
    <SafeAreaProvider initialMetrics={METRICS}>
      <PhotoEditor
        visible={visible}
        photos={PHOTOS}
        ratio="4:5"
        firstIsVideo={false}
        firstSize={{ width: 1080, height: 810 }}
        startId="a"
        onDone={onDone}
        onCancel={onCancel}
      />
    </SafeAreaProvider>
  );

  // when
  await screen.rerender(editor(false));
  await screen.rerender(editor(true));

  // then
  expect(screen.getByRole('button', { name: '없음' })).toBeSelected();
});

it('draws the crop preview and filter thumbnails on sRGB canvases', async () => {
  // given: Skia 이미지가 준비되면 필터 줄 썸네일도 캔버스로 그린다.
  (useImage as jest.Mock).mockReturnValue({ width: () => 1080, height: () => 810 });

  // when
  await show();

  // then
  const canvases = screen.container.queryAll((node) => node.props.colorSpace !== undefined);
  expect(canvases.length).toBeGreaterThan(FILTERS.length);
  for (const canvas of canvases) expect(canvas.props.colorSpace).toBe('srgb');
  (useImage as jest.Mock).mockReturnValue(null);
});
