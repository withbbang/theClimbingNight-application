import { useState } from 'react';
import { View } from 'react-native';

import { useRouter } from 'expo-router';

import { RoleGate } from '@/components/auth/RoleGate';
import { BodyField, isBodyTooLong } from '@/components/feed/BodyField';
import { CropResetNotice } from '@/components/feed/CropResetNotice';
import { MediaPickerStrip } from '@/components/feed/MediaPickerStrip';
import { MediaProgress } from '@/components/feed/MediaProgress';
import { PhotoEditor } from '@/components/feed/PhotoEditor';
import { AppText } from '@/components/ui/AppText';
import { BackButton } from '@/components/ui/BackButton';
import { Button } from '@/components/ui/Button';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { FadeInItem } from '@/components/ui/FadeInItem';
import { Screen } from '@/components/ui/Screen';
import { useCreatePost, type UploadProgress } from '@/hooks/use-create-post';
import { useLeft } from '@/hooks/use-left';
import { INTERRUPTED, MAX_MEDIA, usePostDraft, type WorkProgress } from '@/hooks/use-post-draft';
import { useTheme } from '@/hooks/use-theme';
import { createErrorMessage } from '@/lib/error-message';
import { PhotoError } from '@/lib/upload-photos';
import { VideoError } from '@/lib/video-error';

/** "올리는 중 1/3", 바이트 진행률을 받은 뒤에는 "올리는 중 1/3 · 45%". */
function uploadLabel(progress: UploadProgress) {
  const files = `올리는 중 ${progress.fileIndex}/${progress.fileCount}`;
  if (!progress.hasByteProgress) {
    return files;
  }
  return `${files} · ${Math.floor((progress.sentBytes / Math.max(1, progress.totalBytes)) * 100)}%`;
}

/** "준비 중 2/3"(미리보기·영상 압축) 또는 "사진 처리 중 1/2"(자르기·필터·저장). */
function workLabel(work: WorkProgress) {
  return `${work.phase === 'process' ? '사진 처리 중' : '준비 중'} ${work.index}/${work.count}`;
}

function NewPostForm() {
  const router = useRouter();
  const { space } = useTheme();
  const left = useLeft();
  const create = useCreatePost();
  const post = usePostDraft(() => create.clearError());
  const [body, setBody] = useState('');
  const { draft, work, editor } = post;
  const busy = work !== null;
  const locked = create.isPending || create.isSuccess;

  function changeBody(text: string) {
    create.clearError();
    setBody(text);
  }

  async function submit() {
    const posted = await post.submit((media) => create.submit(media, body.trim()));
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
          items={draft.items}
          max={MAX_MEDIA}
          preparing={busy}
          locked={locked}
          onPick={() => void post.pick()}
          onRemove={post.remove}
          onEdit={post.openEditor}
        />
      </FadeInItem>
      {post.notice ? <CropResetNotice /> : null}
      {work && work.count > 0 ? (
        <MediaProgress
          label={workLabel(work)}
          ratio={(work.index - 1 + work.ratio) / work.count}
        />
      ) : null}
      {post.message ? <ErrorBanner message={post.message} /> : null}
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
            disabled={draft.items.length === 0 || busy || isBodyTooLong(body)}
            onPress={() => void submit()}
          />
        )}
      </FadeInItem>
      {editor ? (
        <PhotoEditor
          visible={post.editorVisible}
          photos={editor.photos}
          ratio={editor.ratio}
          firstIsVideo={editor.firstIsVideo}
          firstSize={editor.firstSize}
          startId={editor.startId}
          onDone={post.finishEdit}
          onCancel={post.cancelEdit}
        />
      ) : null}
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
