import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { launchImageLibraryAsync, type ImagePickerAsset } from 'expo-image-picker';
import { useRouter } from 'expo-router';

import { Video } from 'react-native-compressor';

import { RoleGate } from '@/components/auth/RoleGate';
import { BodyField, isBodyTooLong } from '@/components/feed/BodyField';
import { MediaPickerStrip } from '@/components/feed/MediaPickerStrip';
import { MediaProgress } from '@/components/feed/MediaProgress';
import { AppText } from '@/components/ui/AppText';
import { BackButton } from '@/components/ui/BackButton';
import { Button } from '@/components/ui/Button';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { FadeInItem } from '@/components/ui/FadeInItem';
import { Screen } from '@/components/ui/Screen';
import { useBackgrounded } from '@/hooks/use-backgrounded';
import { useCreatePost, type UploadProgress } from '@/hooks/use-create-post';
import { useLeft } from '@/hooks/use-left';
import { useTheme } from '@/hooks/use-theme';
import { createErrorMessage } from '@/lib/error-message';
import { keepWorking } from '@/lib/keep-working';
import {
  MAX_VIDEOS,
  VIDEO_PREPARE_FAILED,
  checkVideoAsset,
  discardVideoFiles,
  prepareVideo,
} from '@/lib/prepare-video';
import type { PreparedMedia } from '@/lib/upload-media';
import { PhotoError, preparePhoto } from '@/lib/upload-photos';
import { VideoError } from '@/lib/video-error';

/** 한 게시물에 올릴 수 있는 사진·영상 수. */
const MAX_MEDIA = 10;

const TOO_MANY_VIDEOS = '영상은 한 게시물에 3개까지 올릴 수 있어요.';
const INTERRUPTED = '올리기가 중단됐어요. 다시 올려 주세요.';
const PICK_FAILED = '사진을 불러오지 못했어요. 다른 사진을 골라 주세요.';

/** 고른 것 하나를 준비하는 동안의 진행. 영상만 비율이 움직인다. */
interface PrepareProgress {
  phase: 'prepare';
  /** 1부터 */
  index: number;
  count: number;
  ratio: number;
}

function isVideo(asset: ImagePickerAsset) {
  return asset.type === 'video' || (asset.mimeType?.startsWith('video/') ?? false);
}

/** 앱을 떠나서 멈췄을 수 있는 실패. 3분 초과·크기 초과·사진 오류는 그 문구를 그대로 보인다. */
function mayBeStopped(error: unknown) {
  if (error instanceof PhotoError) {
    return false;
  }
  return !(error instanceof VideoError) || error.message === VIDEO_PREPARE_FAILED;
}

/** "올리는 중 1/3", 바이트 진행률을 받은 뒤에는 "올리는 중 1/3 · 45%". */
function uploadLabel(progress: UploadProgress) {
  const files = `올리는 중 ${progress.fileIndex}/${progress.fileCount}`;
  if (!progress.hasByteProgress) {
    return files;
  }
  return `${files} · ${Math.floor((progress.sentBytes / Math.max(1, progress.totalBytes)) * 100)}%`;
}

function discard(items: PreparedMedia[]) {
  for (const item of items) {
    if (item.kind === 'video') {
      discardVideoFiles(item);
    }
  }
}

function NewPostForm() {
  const router = useRouter();
  const { space } = useTheme();
  const left = useLeft();
  const backgrounded = useBackgrounded();
  const create = useCreatePost();
  const [media, setMedia] = useState<PreparedMedia[]>([]);
  const [body, setBody] = useState('');
  const [prepare, setPrepare] = useState<PrepareProgress | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  // 화면을 떠날 때 쓴다. 압축 중인 영상을 멈추고 임시 파일을 지운다.
  const cancelId = useRef<string | null>(null);
  const latest = useRef<PreparedMedia[]>([]);
  const sending = useRef(false);
  const preparing = prepare !== null;
  const locked = create.isPending || create.isSuccess;

  useEffect(() => {
    latest.current = media;
  }, [media]);

  useEffect(
    () => () => {
      if (cancelId.current) {
        Video.cancelCompression(cancelId.current);
      }
      // 올리는 중이면 끝난 뒤 submit이 지운다.
      if (!sending.current) {
        discard(latest.current);
      }
    },
    [],
  );

  async function prepareOne(asset: ImagePickerAsset, step: Omit<PrepareProgress, 'ratio'>) {
    if (!isVideo(asset)) {
      return preparePhoto(asset);
    }
    await checkVideoAsset(asset);
    if (left.current) {
      // 길이를 확인하는 사이 화면을 떠났다. 압축과 화면 켜 두기를 시작하지 않는다.
      throw new Error('left');
    }
    const release = keepWorking('prepare-video', { background: true });
    try {
      return await prepareVideo(
        asset,
        (ratio) => {
          if (!left.current) {
            setPrepare({ ...step, ratio });
          }
        },
        (id) => {
          if (left.current) {
            // 취소 id를 받기 전에 떠났으면 정리 효과가 취소하지 못했다. 여기서 멈춘다.
            Video.cancelCompression(id);
            return;
          }
          cancelId.current = id;
        },
      );
    } finally {
      cancelId.current = null;
      release();
    }
  }

  async function pick() {
    // 고르는 창이 열려 있는 동안에도 고르기 칸을 막는다.
    setPrepare({ phase: 'prepare', index: 0, count: 0, ratio: 0 });
    setPickError(null);
    try {
      const message = await pickAndPrepare();
      if (!left.current) {
        setPickError(message);
      }
    } finally {
      if (!left.current) {
        setPrepare(null);
      }
    }
  }

  /** 고르고 하나씩 준비한다. 보여 줄 문구를 돌려준다. */
  async function pickAndPrepare(): Promise<string | null> {
    const remaining = MAX_MEDIA - media.length;
    let videos = media.filter((item) => item.kind === 'video').length;
    const result = await launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      allowsMultipleSelection: true,
      selectionLimit: remaining,
      orderedSelection: true,
      // 다시 줄여 저장하므로 고를 때는 압축하지 않는다.
      quality: 1,
    }).catch(() => null);
    if (!result) {
      return PICK_FAILED;
    }
    if (result.canceled) {
      return null;
    }
    // 영상은 고른 순서대로 앞에서부터 3개까지만 받는다.
    const picked = result.assets.slice(0, remaining);
    const assets = picked.filter((asset) => {
      if (!isVideo(asset)) {
        return true;
      }
      videos += 1;
      return videos <= MAX_VIDEOS;
    });
    let message = assets.length < picked.length ? TOO_MANY_VIDEOS : null;
    backgrounded.current = false;
    // 하나씩 준비해서 다 되는 대로 줄에 넣는다. 고른 순서를 지킨다.
    for (const [i, asset] of assets.entries()) {
      if (left.current) {
        return null;
      }
      const step = { phase: 'prepare' as const, index: i + 1, count: assets.length };
      setPrepare({ ...step, ratio: 0 });
      try {
        const item = await prepareOne(asset, step);
        if (left.current) {
          discard([item]);
          return null;
        }
        changeMedia((current) => [...current, item].slice(0, MAX_MEDIA));
      } catch (error) {
        if (left.current) {
          // 화면을 떠나서 멈춘 것이다. 실패 문구를 보이지 않는다.
          return null;
        }
        if (backgrounded.current && mayBeStopped(error)) {
          // 앱을 떠나서 멈췄다. 남은 것도 다시 고르게 한다.
          return INTERRUPTED;
        }
        // 준비하지 못한 것만 빼고 나머지는 계속 준비한다.
        message ??=
          error instanceof PhotoError || error instanceof VideoError ? error.message : PICK_FAILED;
      }
    }
    return message;
  }

  function changeMedia(next: (current: PreparedMedia[]) => PreparedMedia[]) {
    create.clearError();
    setMedia(next);
  }

  function remove(index: number) {
    const item = media[index];
    if (item) {
      discard([item]);
    }
    changeMedia((current) => current.filter((_, i) => i !== index));
  }

  function changeBody(text: string) {
    create.clearError();
    setBody(text);
  }

  async function submit() {
    const sent = media;
    sending.current = true;
    const posted = await create.submit(sent, body.trim());
    sending.current = false;
    if (posted || left.current) {
      // 다 올렸거나 이미 화면을 떠났다. 임시 파일은 더 쓰지 않는다.
      discard(sent);
    }
    if (posted && !left.current) {
      router.dismissTo('/feed');
    }
  }

  const error = create.mayBePosted
    ? '올라갔는지 확인하지 못했어요. 피드에서 먼저 확인해 주세요.'
    : create.interrupted
      ? INTERRUPTED
      : create.error
        ? create.error instanceof PhotoError || create.error instanceof VideoError
          ? create.error.message
          : createErrorMessage(create.error)
        : null;

  return (
    <View style={{ gap: space(5) }}>
      <FadeInItem index={0} style={{ gap: space(1) }}>
        <AppText variant="display" accessibilityRole="header">
          사진·영상 올리기
        </AppText>
        <AppText tone="muted">오늘 오른 벽을 남겨 보세요.</AppText>
      </FadeInItem>
      <FadeInItem index={1}>
        <MediaPickerStrip
          media={media}
          max={MAX_MEDIA}
          preparing={preparing}
          locked={locked}
          onPick={() => void pick()}
          onRemove={remove}
        />
      </FadeInItem>
      {prepare && prepare.count > 0 ? (
        <MediaProgress
          label={`준비 중 ${prepare.index}/${prepare.count}`}
          ratio={(prepare.index - 1 + prepare.ratio) / prepare.count}
        />
      ) : null}
      {pickError ? <ErrorBanner message={pickError} /> : null}
      <FadeInItem index={2}>
        <BodyField value={body} onChangeText={changeBody} editable={!locked} />
      </FadeInItem>
      {create.progress ? (
        <MediaProgress
          label={uploadLabel(create.progress)}
          ratio={create.progress.sentBytes / Math.max(1, create.progress.totalBytes)}
        />
      ) : null}
      {error ? <ErrorBanner message={error} /> : null}
      <FadeInItem index={3}>
        {create.mayBePosted ? (
          // 다시 올리면 같은 글이 둘이 될 수 있으니 피드에서 먼저 보게 한다.
          <Button label="피드에서 확인" onPress={() => router.dismissTo('/feed')} />
        ) : (
          <Button
            label={create.interrupted ? '다시 올리기' : error ? '다시 시도' : '올리기'}
            loading={locked}
            disabled={media.length === 0 || preparing || isBodyTooLong(body)}
            onPress={() => void submit()}
          />
        )}
      </FadeInItem>
    </View>
  );
}

export default function NewPostScreen() {
  return (
    <Screen scroll>
      <BackButton />
      <RoleGate role="USER" description="로그인하면 사진과 영상을 올릴 수 있어요.">
        <NewPostForm />
      </RoleGate>
    </Screen>
  );
}
