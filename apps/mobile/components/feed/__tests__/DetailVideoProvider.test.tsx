import { Text } from 'react-native';

import { useIsFocused } from 'expo-router';
import { useVideoPlayer } from 'expo-video';

import { act, render } from '@testing-library/react-native';

import { DetailVideoProvider } from '@/components/feed/DetailVideoProvider';
import { useAutoplayAllowed } from '@/hooks/use-autoplay-allowed';
import { media } from '@/test-utils/posts';

jest.mock('expo-router', () => ({ useIsFocused: jest.fn() }));
jest.mock('expo-video', () => ({ useVideoPlayer: jest.fn(), VideoView: () => null }));
jest.mock('expo', () => ({ useEventListener: jest.fn() }));
jest.mock('@/hooks/use-autoplay-allowed', () => ({ useAutoplayAllowed: jest.fn() }));

const VIDEO = media(11, { type: 'VIDEO', url: 'https://media.test/p/11/v.mp4', durationMs: 5_000 });

const player = {
  loop: false,
  muted: false,
  audioMixingMode: 'auto',
  play: jest.fn(),
  pause: jest.fn(),
  replaceAsync: jest.fn(),
};

function ui() {
  return (
    <DetailVideoProvider media={[VIDEO]}>
      <Text>x</Text>
    </DetailVideoProvider>
  );
}

beforeEach(() => {
  player.play.mockReset();
  player.pause.mockReset();
  player.replaceAsync.mockReset().mockResolvedValue(undefined);
  jest.mocked(useVideoPlayer).mockImplementation((_source, setup) => {
    setup?.(player as never);
    return player as never;
  });
  jest.mocked(useIsFocused).mockReturnValue(true);
});

it('autoplays once loaded when allowed', async () => {
  jest.mocked(useAutoplayAllowed).mockReturnValue(true);
  await render(ui());
  await act(async () => {});
  expect(player.play).toHaveBeenCalledTimes(1);
});

it('does not autoplay when not allowed', async () => {
  jest.mocked(useAutoplayAllowed).mockReturnValue(false);
  await render(ui());
  await act(async () => {});
  expect(player.play).not.toHaveBeenCalled();
});

it('pauses an autoplaying video when allowed turns off', async () => {
  // given: 허용 상태로 자동 재생 시작
  jest.mocked(useAutoplayAllowed).mockReturnValue(true);
  const { rerender } = await render(ui());
  await act(async () => {});
  expect(player.play).toHaveBeenCalledTimes(1);
  player.pause.mockClear();

  // when: 연결이 셀룰러로 확인되어 허용이 꺼짐
  jest.mocked(useAutoplayAllowed).mockReturnValue(false);
  await rerender(ui());

  // then
  expect(player.pause).toHaveBeenCalledTimes(1);
});
