import { useState } from 'react';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import { useBackgrounded } from '@/hooks/use-backgrounded';
import { useSubmit } from '@/hooks/use-submit';
import { isDisconnected, mayBeDone } from '@/lib/error-message';
import { notifyError, notifySuccess } from '@/lib/haptics';
import { keepWorking } from '@/lib/keep-working';
import { createDraft, publishPost } from '@/lib/post-api';
import { uploadMedia, type PreparedMedia } from '@/lib/upload-media';
import type { PostMediaSpec } from '@/types/api/post';

export interface UploadProgress {
  phase: 'upload';
  sentBytes: number;
  totalBytes: number;
  /** 지금 올리는 파일. 1부터. */
  fileIndex: number;
  fileCount: number;
  /** 네이티브 바이트 진행률을 한 번이라도 받았다. 못 받았으면 %를 보이지 않는다. */
  hasByteProgress: boolean;
}

interface NewPost {
  media: PreparedMedia[];
  body: string;
}

function spec(item: PreparedMedia): PostMediaSpec {
  const { byteSize, width, height } = item;
  return item.kind === 'video'
    ? { contentType: item.contentType, byteSize, width, height, durationMs: item.durationMs }
    : { contentType: item.contentType, byteSize, width, height };
}

/** 초안을 만들고 → 사진·영상을 R2에 올리고 → 게시한다. 하나라도 못 올리면 게시하지 않는다. */
export function useCreatePost() {
  const client = useQueryClient();
  const backgrounded = useBackgrounded();
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  // 게시 요청을 보냈는데 답을 못 받았다. 다시 보내면 같은 글이 둘이 될 수 있다.
  const [mayBePosted, setMayBePosted] = useState(false);
  // 올리는 중에 앱을 떠났다가 실패했다.
  const [interrupted, setInterrupted] = useState(false);
  const mutation = useMutation({
    mutationFn: async ({ media, body }: NewPost) => {
      setMayBePosted(false);
      setInterrupted(false);
      backgrounded.current = false;
      const totalBytes = media.reduce((sum, item) => sum + item.byteSize, 0);
      const fileCount = media.length;
      let hasByteProgress = false;
      setProgress({
        phase: 'upload',
        sentBytes: 0,
        totalBytes,
        fileIndex: 1,
        fileCount,
        hasByteProgress,
      });
      const release = keepWorking('create-post', {
        background: media.some((item) => item.kind === 'video'),
      });
      // 앱을 떠나서 멈출 수 있는 단계. 서버가 답한 오류는 그 문구를 그대로 보인다.
      let stage: 'draft' | 'upload' | 'publish' = 'draft';
      try {
        const draft = await createDraft(media.map(spec));
        stage = 'upload';
        await uploadMedia(draft.uploads, media, (update) => {
          hasByteProgress ||= update.fromBytes;
          setProgress({
            phase: 'upload',
            sentBytes: update.sentBytes,
            totalBytes: update.totalBytes,
            fileIndex: update.fileIndex,
            fileCount: update.fileCount,
            hasByteProgress,
          });
        });
        stage = 'publish';
        try {
          return await publishPost(draft.postId, body);
        } catch (error) {
          setMayBePosted(mayBeDone(error) || isDisconnected(error));
          throw error;
        }
      } catch (error) {
        const stoppable = stage === 'upload' || (stage === 'draft' && isDisconnected(error));
        setInterrupted(backgrounded.current && stoppable);
        throw error;
      } finally {
        release();
      }
    },
    onSuccess: notifySuccess,
    onError: notifyError,
    onSettled: () => {
      setProgress(null);
      // 게시 응답을 못 받았어도 서버는 게시했을 수 있으니 실패해도 다시 받는다.
      void client.invalidateQueries({ queryKey: ['posts', 'mine', 'in-progress'] });
    },
  });
  const send = useSubmit(mutation);
  const failed = mutation.isError;
  return {
    submit: (media: PreparedMedia[], body: string) => send({ media, body }),
    progress,
    error: mutation.error,
    mayBePosted: failed && mayBePosted,
    /** 앱을 떠나서 멈췄다. 고른 것과 본문은 그대로 두고 처음부터 다시 올리게 한다. */
    interrupted: failed && !mayBePosted && interrupted,
    /** 입력을 바꾸면 지난 오류를 지운다. 게시됐을 수 있으면 지우지 않는다. */
    clearError: () => {
      if (failed && !mayBePosted) {
        mutation.reset();
      }
    },
    isPending: mutation.isPending,
    isSuccess: mutation.isSuccess,
  };
}
