import {
  createContext,
  useCallback,
  useContext,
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
import { useVideoPlayer, type VideoPlayer } from 'expo-video';

import { useAutoplayAllowed } from '@/hooks/use-autoplay-allowed';
import { chooseActiveMedia, VISIBLE_THRESHOLD, type ActiveMedia } from '@/lib/video-autoplay';
import { videoSound } from '@/lib/video-sound';
import type { PostResponse } from '@/types/api/post';

export interface FeedVideoValue {
  player: VideoPlayer;
  /** 지금 재생할 미디어. 자동 재생을 못 하거나 멈춰야 하면 null. */
  activeId: number | null;
  /** 플레이어에 지금 실려 있는 미디어. 바꾸는 중이면 null이라 어떤 카드도 플레이어를 그리지 않는다. */
  loadedId: number | null;
  failedId: number | null;
  allowed: boolean;
  /** 상세 화면처럼 기본 재생 버튼·탐색 막대를 보인다. 피드는 false. */
  controls: boolean;
  muted: boolean;
  toggleMuted: () => void;
  reportPage: (postId: number, index: number) => void;
  /** 60% 이상 보이는 카드의 글 id를 위에서부터. */
  reportVisible: (postIds: number[]) => void;
}

export const FeedVideoContext = createContext<FeedVideoValue | null>(null);

type FeedVideoReport = Pick<FeedVideoValue, 'reportPage' | 'reportVisible'>;
/** 재생 상태가 바뀌어도 그대로인 알림 함수만 둔다. 목록과 카드가 재생 상태 때문에 다시 그려지지 않게 한다. */
export const FeedVideoReportContext = createContext<FeedVideoReport | null>(null);

/** 피드 밖(상세 등)에서는 null이다. */
export function useFeedVideo() {
  return useContext(FeedVideoContext);
}

/** 피드 밖에서는 null이다. */
export function useFeedVideoReport() {
  return useContext(FeedVideoReportContext);
}

/** 테스트에서 처음 상태로 돌린다. */
export function resetFeedMuted() {
  videoSound.reset();
}

export function applySound(player: VideoPlayer, muted: boolean) {
  // 소리를 끈 동안에는 다른 앱 음악을 멈추지 않는다.
  player.audioMixingMode = muted ? 'mixWithOthers' : 'auto';
  player.muted = muted;
}

function sameMedia(a: ActiveMedia | null, b: ActiveMedia | null) {
  return a?.mediaId === b?.mediaId && a?.url === b?.url;
}

/** 피드 화면에 하나. 플레이어 하나를 만들어 보이는 카드 사이에서 돌려 쓴다. */
export function FeedVideoProvider({
  posts,
  children,
}: {
  posts: PostResponse[];
  children: ReactNode;
}) {
  const player = useVideoPlayer(null, (created) => {
    created.loop = true;
    applySound(created, videoSound.feedMuted());
  });
  const muted = useSyncExternalStore(videoSound.subscribe, videoSound.feedMuted);
  const allowed = useAutoplayAllowed();
  const focused = useIsFocused();
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');

  const postsRef = useRef(posts);
  const visibleRef = useRef<number[]>([]);
  const pagesRef = useRef(new Map<number, number>());
  const [chosen, setChosen] = useState<ActiveMedia | null>(null);

  const recompute = useCallback(() => {
    const byId = new Map(postsRef.current.map((p) => [p.id, p]));
    const next = chooseActiveMedia(
      visibleRef.current.map((postId) => ({ postId, percent: VISIBLE_THRESHOLD })),
      (postId) => pagesRef.current.get(postId) ?? 0,
      (postId) => byId.get(postId)?.media ?? [],
    );
    setChosen((prev) => (sameMedia(prev, next) ? prev : next));
  }, []);

  useEffect(() => {
    postsRef.current = posts;
    recompute();
  }, [posts, recompute]);

  const reportVisible = useCallback(
    (postIds: number[]) => {
      visibleRef.current = postIds;
      recompute();
    },
    [recompute],
  );
  const reportPage = useCallback(
    (postId: number, index: number) => {
      if (pagesRef.current.get(postId) === index) {
        return;
      }
      pagesRef.current.set(postId, index);
      recompute();
    },
    [recompute],
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      setForeground(state !== 'background');
    });
    return () => subscription.remove();
  }, []);

  const target = allowed && focused && foreground ? chosen : null;
  const targetId = target?.mediaId ?? null;
  const targetUrl = target?.url ?? null;

  const [loadedId, setLoadedId] = useState<number | null>(null);
  const [failedId, setFailedId] = useState<number | null>(null);
  const loadedRef = useRef<number | null>(null);
  // 숨김 → 복원이면 같은 미디어 id에 새 주소(새 공개 키, 예전 파일은 지워짐)가 온다. 주소까지 같아야 다시 쓴다.
  const loadedUrlRef = useRef<string | null>(null);
  const requestedRef = useRef<number | null>(null);
  // 빠르게 넘기면 먼저 부른 replaceAsync가 나중에 끝날 수 있다. 마지막 요청만 재생한다.
  const tokenRef = useRef(0);

  useEffect(() => {
    const token = ++tokenRef.current;
    if (targetId === null || targetUrl === null) {
      player.pause();
      return;
    }
    requestedRef.current = targetId;
    if (loadedRef.current === targetId && loadedUrlRef.current === targetUrl) {
      player.play();
      return;
    }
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
        player.play();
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

  useEffect(() => {
    applySound(player, muted);
  }, [muted, player]);

  const toggleMuted = useCallback(() => videoSound.set(!videoSound.feedMuted()), []);

  const value = useMemo<FeedVideoValue>(
    () => ({
      player,
      activeId: targetId,
      loadedId,
      failedId,
      allowed,
      controls: false,
      muted,
      toggleMuted,
      reportPage,
      reportVisible,
    }),
    [player, targetId, loadedId, failedId, allowed, muted, toggleMuted, reportPage, reportVisible],
  );

  const report = useMemo(() => ({ reportPage, reportVisible }), [reportPage, reportVisible]);

  return (
    <FeedVideoReportContext.Provider value={report}>
      <FeedVideoContext.Provider value={value}>{children}</FeedVideoContext.Provider>
    </FeedVideoReportContext.Provider>
  );
}
