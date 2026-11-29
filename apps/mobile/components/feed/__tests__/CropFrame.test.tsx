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
