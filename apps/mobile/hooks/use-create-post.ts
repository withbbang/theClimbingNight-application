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
      setProgress({ phase: 'upload', sentBytes: 0, totalBytes });
      const release = keepWorking('create-post', {
        background: media.some((item) => item.kind === 'video'),
      });
      try {
        const draft = await createDraft(media.map(spec));
        await uploadMedia(draft.uploads, media, (sentBytes, total) =>
          setProgress({ phase: 'upload', sentBytes, totalBytes: total }),
        );
        try {
          return await publishPost(draft.postId, body);
        } catch (error) {
          setMayBePosted(mayBeDone(error) || isDisconnected(error));
          throw error;
        }
      } catch (error) {
        setInterrupted(backgrounded.current);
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
