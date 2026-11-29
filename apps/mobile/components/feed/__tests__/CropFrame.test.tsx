import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { CropFrame } from '@/components/feed/CropFrame';
import { CENTERED } from '@/lib/photo-crop';

const FRAME = { x: 46, y: 20, width: 309, height: 309 };

async function show() {
  await render(
    <GestureHandlerRootView>
      <CropFrame
        image={null}
        size={{ width: 1080, height: 720 }}
        ratio={1}
        crop={CENTERED}
        matrix={null}
        stage={{ width: 402, height: 349 }}
        frame={FRAME}
        label="1번째 사진 자르기"
        onChange={jest.fn()}
      />
    </GestureHandlerRootView>,
  );
}

it('places the frame border and gesture area at the frame position in the stage', async () => {
  // given / when
  await show();

  // then
  const style = StyleSheet.flatten(screen.getByLabelText('1번째 사진 자르기').props.style);
  expect(style).toMatchObject({ position: 'absolute', left: 46, top: 20, width: 309, height: 309 });
});

it('draws the preview on an sRGB canvas so the filter matrix runs on the same values as the saved file', async () => {
  // given / when
  await show();

  // then: 기본값(p3)이면 행렬이 P3 값에 걸려 저장 결과(sRGB)와 색이 달라진다.
  const canvases = screen.container.queryAll((node) => node.props.colorSpace !== undefined);
  expect(canvases.length).toBeGreaterThan(0);
  for (const canvas of canvases) expect(canvas.props.colorSpace).toBe('srgb');
});
