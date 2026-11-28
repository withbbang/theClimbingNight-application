import { Text } from 'react-native';

import { useIsFocused } from 'expo-router';
import { useVideoPlayer } from 'expo-video';
import { useEventListener } from 'expo';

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
  playing: false,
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
  player.playing = false;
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

it('autoplays when allowed turns on after the video is already loaded', async () => {
  // given: 연결 종류를 모를 때 로드가 먼저 끝남
  jest.mocked(useAutoplayAllowed).mockReturnValue(false);
  const { rerender } = await render(ui());
  await act(async () => {});
  expect(player.play).not.toHaveBeenCalled();

  // when: 연결 종류가 확인되어 허용이 켜짐
  jest.mocked(useAutoplayAllowed).mockReturnValue(true);
  await rerender(ui());

  // then
  expect(player.play).toHaveBeenCalledTimes(1);
});

it('does not autoplay again when the user started and paused playback', async () => {
  // given: 허용이 꺼진 채 로드, 사용자가 직접 재생
  jest.mocked(useAutoplayAllowed).mockReturnValue(false);
  const { rerender } = await render(ui());
  await act(async () => {});
  // 앞선 테스트의 등록도 남아 있으니 지금 화면의 마지막 등록을 쓴다.
  const call = jest
    .mocked(useEventListener)
    .mock.calls.filter((c) => c[1] === 'playingChange')
    .at(-1);
  const onPlaying = call![2] as unknown as (e: { isPlaying: boolean }) => void;
  await act(async () => onPlaying({ isPlaying: true }));
  await act(async () => onPlaying({ isPlaying: false }));

  // when: 허용이 켜짐
  jest.mocked(useAutoplayAllowed).mockReturnValue(true);
  await rerender(ui());

  // then
  expect(player.play).not.toHaveBeenCalled();
});

it('reloads the same video when it comes back with a new address', async () => {
  // given: 불러온 영상
  jest.mocked(useAutoplayAllowed).mockReturnValue(true);
  const { rerender } = await render(ui());
  await act(async () => {});
  const restored = media(11, {
    type: 'VIDEO',
    url: 'https://media.test/p/99/v.mp4',
    durationMs: 5_000,
  });

  // when: 숨김 → 복원으로 같은 id에 새 주소가 옴
  await rerender(
    <DetailVideoProvider media={[restored]}>
      <Text>x</Text>
    </DetailVideoProvider>,
  );
  await act(async () => {});

  // then
  expect(player.replaceAsync).toHaveBeenCalledTimes(2);
  expect(player.replaceAsync).toHaveBeenLastCalledWith('https://media.test/p/99/v.mp4');
});
