import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';

import { useEventListener } from 'expo';
import { useIsFocused } from 'expo-router';
import { useVideoPlayer } from 'expo-video';

import {
  applySound,
  FeedVideoContext,
  FeedVideoReportContext,
  type FeedVideoValue,
} from '@/components/feed/FeedVideoProvider';
import { useAutoplayAllowed } from '@/hooks/use-autoplay-allowed';
import { videoSound } from '@/lib/video-sound';
import type { PostMediaResponse } from '@/types/api/post';

const noop = () => {};
const PAUSE_SETTLE_MS = 300;

/**
 * 게시물 상세에 하나. 지금 넘겨 둔 장이 영상이면 플레이어에 싣고 기본 재생 버튼을 보인다.
 * 자동 재생을 못 하면(셀룰러 끔·동작 줄이기) 싣기만 하고, 사용자가 재생을 눌러야 재생한다.
 * 반복하지 않는다. 화면을 떠나거나 앱이 내려가면 멈춘다. 플레이어는 화면이 사라질 때 놓인다.
 */
export function DetailVideoProvider({
  media,
  children,
}: {
  media: PostMediaResponse[];
  children: ReactNode;
}) {
  const player = useVideoPlayer(null, (created) => {
    created.loop = false;
    applySound(created, videoSound.detailMuted());
  });
  const muted = useSyncExternalStore(videoSound.subscribe, videoSound.detailMuted);
  const allowed = useAutoplayAllowed();
  const allowedRef = useRef(allowed);
  // 자동 재생으로 시작한 재생. 사용자가 누른 재생과 구분해, 허용이 꺼지면 자동 재생만 멈춘다.
  const autoPlayingRef = useRef(false);
  // 이번에 싣은 영상에 대해 자동 재생을 이미 판단했거나 사용자가 재생을 시작했다. 다시 자동 재생하지 않는다.
  const autoDecidedRef = useRef(false);
  const focused = useIsFocused();
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');
  const [page, setPage] = useState(0);

  const current = media[page];
  const target = focused && foreground && current?.type === 'VIDEO' && current.url ? current : null;
  const targetId = target?.id ?? null;
  const targetUrl = target?.url ?? null;

  // 사용자가 보고 있는 동안에만 재생·멈춤을 기억한다. 화면을 떠나거나 앱이 내려가며 멈춘 것은
  // 사용자가 멈춘 것이 아니니, 같은 영상으로 돌아오면 이어서 재생한다.
  const watchingRef = useRef(false);
  const resumeRef = useRef(false);
  const targetIdRef = useRef(targetId);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      // 앱이 내려가며 플레이어가 스스로 멈추기 전에 기록을 끊는다.
      watchingRef.current = state === 'active' && targetIdRef.current !== null;
      setForeground(state !== 'background');
    });
    return () => subscription.remove();
  }, []);

  const [loadedId, setLoadedId] = useState<number | null>(null);
  const [failedId, setFailedId] = useState<number | null>(null);
  const loadedRef = useRef<number | null>(null);
  // 숨김 → 복원이면 같은 미디어 id에 새 주소(새 공개 키, 예전 파일은 지워짐)가 온다. 주소까지 같아야 다시 쓴다.
  const loadedUrlRef = useRef<string | null>(null);
  const requestedRef = useRef<number | null>(null);
  const tokenRef = useRef(0);

  // 허용이 바뀌면 다시 판단한다. Android는 replaceAsync가 연결 종류를 알기 전에 끝나 허용이 늦게 켜진다.
  useEffect(() => {
    allowedRef.current = allowed;
    if (!allowed) {
      if (autoPlayingRef.current) {
        autoPlayingRef.current = false;
        player.pause();
      }
      return;
    }
    if (
      targetIdRef.current !== null &&
      loadedRef.current === targetIdRef.current &&
      !autoDecidedRef.current &&
      !player.playing
    ) {
      autoDecidedRef.current = true;
      autoPlayingRef.current = true;
      player.play();
    }
  }, [allowed, player]);

  useEffect(() => {
    const token = ++tokenRef.current;
    targetIdRef.current = targetId;
    watchingRef.current = targetId !== null && AppState.currentState !== 'background';
    if (targetId === null || targetUrl === null) {
      player.pause();
      return;
    }
    requestedRef.current = targetId;
    if (loadedRef.current === targetId && loadedUrlRef.current === targetUrl) {
      if (resumeRef.current) {
        player.play();
      }
      return;
    }
    resumeRef.current = false;
    autoPlayingRef.current = false;
    autoDecidedRef.current = false;
    loadedRef.current = null;
    setLoadedId(null);
    setFailedId(null);
    player.pause();
    player
      .replaceAsync(targetUrl)
      .then(() => {
        if (token !== tokenRef.current) {
          return;
        }
        loadedRef.current = targetId;
        loadedUrlRef.current = targetUrl;
        setLoadedId(targetId);
        if (allowedRef.current) {
          autoDecidedRef.current = true;
          autoPlayingRef.current = true;
          player.play();
        }
      })
      .catch(() => {
        if (token === tokenRef.current) {
          setFailedId(targetId);
        }
      });
  }, [player, targetId, targetUrl]);

  useEventListener(player, 'statusChange', ({ status }) => {
    if (status === 'error' && requestedRef.current !== null) {
      loadedRef.current = null;
      setLoadedId(null);
      setFailedId(requestedRef.current);
    }
  });

  // Android는 앱이 내려갈 때 플레이어가 먼저 멈추고 AppState 알림이 뒤에 온다. 멈춤은 잠깐 기다렸다가
  // 그때도 보고 있는 중이면 사용자가 멈춘 것으로 기록한다.
  const pauseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => clearTimeout(pauseTimerRef.current ?? undefined), []);
  useEventListener(player, 'playingChange', ({ isPlaying }) => {
    clearTimeout(pauseTimerRef.current ?? undefined);
    if (isPlaying) {
      if (!autoPlayingRef.current) {
        // 앱이 건 재생이 아니다. 사용자가 시작했으니 자동 재생으로 되살리지 않는다.
        autoDecidedRef.current = true;
      }
      if (watchingRef.current) {
        resumeRef.current = true;
      }
      return;
    }
    pauseTimerRef.current = setTimeout(() => {
      if (watchingRef.current) {
        resumeRef.current = false;
      }
    }, PAUSE_SETTLE_MS);
  });

  // iOS 기본 재생 막대의 소리 버튼으로 바꾼 것도 앱이 기억하는 소리 상태에 맞춘다.
  useEventListener(player, 'mutedChange', ({ muted: next }) => {
    if (next !== videoSound.detailMuted()) {
      videoSound.set(next);
    }
  });

  useEffect(() => {
    applySound(player, muted);
  }, [muted, player]);

  const toggleMuted = useCallback(() => videoSound.set(!videoSound.detailMuted()), []);
  const reportPage = useCallback((_postId: number, index: number) => setPage(index), []);

  const value = useMemo<FeedVideoValue>(
    () => ({
      player,
      activeId: targetId,
      loadedId,
      failedId,
      allowed,
      controls: true,
      muted,
      toggleMuted,
      reportPage,
      reportVisible: noop,
    }),
    [player, targetId, loadedId, failedId, allowed, muted, toggleMuted, reportPage],
  );
  const report = useMemo(() => ({ reportPage, reportVisible: noop }), [reportPage]);

  return (
    <FeedVideoReportContext.Provider value={report}>
      <FeedVideoContext.Provider value={value}>{children}</FeedVideoContext.Provider>
    </FeedVideoReportContext.Provider>
  );
}
