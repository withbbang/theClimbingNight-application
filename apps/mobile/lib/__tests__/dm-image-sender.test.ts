import type { ImagePickerAsset } from 'expo-image-picker';

import { QueryClient, QueryObserver } from '@tanstack/react-query';

import { dmKeys } from '@/hooks/use-dm';
import type { RoomMessages } from '@/hooks/use-room-messages';
import {
  checkPendingDmImages,
  discardDmImage,
  DM_IMAGE_PICK_LIMIT,
  markDmImageFailed,
  retryDmImage,
  sendDmImages,
} from '@/lib/dm-image-sender';
import { mergeMessages, type LocalMessage } from '@/lib/dm-messages';
import { putFile } from '@/lib/upload-media';
import { deleteQuietly, PhotoError, prepareDmPhoto, type PreparedPhoto } from '@/lib/upload-photos';
import { fail, mockServer, ok, type Reply } from '@/test-utils/app';
import type { DmMessageResponse, DmSenderResponse } from '@/types/api/dm';

jest.mock('@/lib/apply-filter', () => ({ writeSrgbJpeg: jest.fn() }));
jest.mock('@/lib/upload-photos', () => ({
  ...jest.requireActual('@/lib/upload-photos'),
  prepareDmPhoto: jest.fn(),
  deleteQuietly: jest.fn(),
}));
jest.mock('@/lib/upload-media', () => ({ putFile: jest.fn() }));

const prepare = prepareDmPhoto as jest.Mock;
const put = putFile as jest.Mock;
const deleted = deleteQuietly as jest.Mock;

const ROOM = 1;
const me: DmSenderResponse = { id: 7, nickname: '별이', avatarUrl: null };
const asset = (n: number): ImagePickerAsset => ({
  uri: `file:///picked/${n}.heic`,
  width: 4000,
  height: 3000,
});
const prepared = (uri: string): PreparedPhoto => ({
  kind: 'photo',
  uri: uri.replace('picked', 'cache').replace('.heic', '.jpg'),
  width: 2048,
  height: 1536,
  byteSize: 1000,
  contentType: 'image/jpeg',
});

let client: QueryClient;
/** 요청·업로드가 일어난 순서. */
let log: string[];

function messages(): LocalMessage[] {
  return client.getQueryData<RoomMessages>(dmKeys.messages(ROOM))?.messages ?? [];
}

/** 요청 본문의 clientMessageId에 맞춰 mediaId를 11, 12, …로 내준다. */
function startReplies() {
  let next = 11;
  return () => {
    const mediaId = next;
    next += 1;
    log.push(`start ${mediaId}`);
    return ok({
      mediaId,
      status: 'UPLOADING',
      url: `https://r2.test/uploads/${mediaId}.jpg?X-Amz-Signature=s`,
      headers: { 'Content-Type': 'image/jpeg', 'Content-Length': '1000' },
      expiresAt: '2026-12-01T03:15:00Z',
    });
  };
}

function completeReply(mediaId: number): () => Reply {
  return () => {
    log.push(`complete ${mediaId}`);
    return ok({ mediaId, status: 'PROCESSING', messageId: null, image: null });
  };
}

function server(extra: Record<string, Reply | (() => Reply)> = {}) {
  const start = startReplies();
  return mockServer({
    [`POST /dm/rooms/${ROOM}/images`]: start,
    'POST /dm/images/11/complete': completeReply(11),
    'POST /dm/images/12/complete': completeReply(12),
    'POST /dm/images/13/complete': completeReply(13),
    ...extra,
  });
}

/** 큐가 끝까지 돌게 한다. */
async function settle() {
  for (let i = 0; i < 20; i += 1) {
    await jest.advanceTimersByTimeAsync(5);
  }
}

beforeEach(() => {
  jest.useFakeTimers();
  log = [];
  client = new QueryClient();
  client.setQueryData<RoomMessages>(dmKeys.messages(ROOM), {
    messages: [],
    cursor: null,
    syncedId: 0,
    syncedEpoch: 0,
  });
  prepare.mockReset().mockImplementation(async (picked: ImagePickerAsset) => prepared(picked.uri));
  put.mockReset().mockImplementation(async (upload: { url: string }) => {
    log.push(`put ${upload.url.split('/').pop()?.split('.')[0]}`);
  });
  deleted.mockReset();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('sendDmImages', () => {
  it('allows picking up to ten photos', () => {
    expect(DM_IMAGE_PICK_LIMIT).toBe(10);
  });

  it('adds local photo bubbles at once in the picked order', () => {
    // given
    server();

    // when
    sendDmImages(client, ROOM, me, [asset(1), asset(2), asset(3)]);

    // then
    const locals = messages();
    expect(locals.map((m) => m.localImage?.uri)).toEqual([
      'file:///picked/1.heic',
      'file:///picked/2.heic',
      'file:///picked/3.heic',
    ]);
    for (const local of locals) {
      expect(local.id).toBeLessThan(0);
      expect(local.type).toBe('IMAGE');
      expect(local.local).toBe('uploading');
      expect(local.localImage?.progress).toBe(0);
      expect(local.sender).toEqual(me);
    }
    expect(new Set(locals.map((m) => m.id)).size).toBe(3);
  });

  it('uploads one photo at a time, starting the next after the previous completes', async () => {
    // given
    server();

    // when
    sendDmImages(client, ROOM, me, [asset(1), asset(2), asset(3)]);
    await settle();

    // then
    expect(log).toEqual([
      'start 11',
      'put 11',
      'complete 11',
      'start 12',
      'put 12',
      'complete 12',
      'start 13',
      'put 13',
      'complete 13',
    ]);
  });

  it('sends the clientMessageId and prepared size when starting', async () => {
    // given
    const api = server();

    // when
    sendDmImages(client, ROOM, me, [asset(1)]);
    await settle();

    // then
    const start = api.calls.find((call) => call.path === `/dm/rooms/${ROOM}/images`);
    expect(start?.body).toEqual({
      clientMessageId: messages()[0].clientMessageId,
      contentType: 'image/jpeg',
      byteSize: 1000,
    });
    expect(put).toHaveBeenCalledWith(
      expect.objectContaining({ url: expect.stringContaining('/uploads/11.jpg') }),
      { uri: 'file:///cache/1.jpg', byteSize: 1000 },
      expect.any(Function),
    );
  });

  it('reflects upload progress on the local bubble', async () => {
    // given
    server();
    let finish: () => void = () => {};
    let onSent: (bytes: number) => void = () => {};
    put.mockImplementation(
      (_upload: unknown, _file: unknown, sent: (bytes: number) => void) =>
        new Promise<void>((resolve) => {
          onSent = sent;
          finish = resolve;
        }),
    );
    sendDmImages(client, ROOM, me, [asset(1)]);
    await settle();

    // when
    onSent(500);

    // then
    expect(messages()[0].localImage?.progress).toBe(0.5);
    finish();
    await settle();
  });

  it('marks the bubble processing with the mediaId after complete and deletes the prepared file', async () => {
    // given
    server();

    // when
    sendDmImages(client, ROOM, me, [asset(1)]);
    await settle();

    // then
    const local = messages()[0];
    expect(local.local).toBe('processing');
    expect(local.localImage?.mediaId).toBe(11);
    expect(local.localImage?.preparedUri).toBeUndefined();
    expect(deleted).toHaveBeenCalledWith('file:///cache/1.jpg');
  });

  it('fails a photo whose PUT fails twice and keeps sending the rest', async () => {
    // given
    server();
    put.mockImplementation(async (upload: { url: string }) => {
      if (upload.url.includes('/uploads/11.jpg')) {
        log.push('put 11 failed');
        throw new Error('R2 PUT 500');
      }
      log.push('put 12');
    });

    // when
    sendDmImages(client, ROOM, me, [asset(1), asset(2)]);
    await settle();

    // then
    expect(log).toEqual([
      'start 11',
      'put 11 failed',
      'put 11 failed',
      'start 12',
      'put 12',
      'complete 12',
    ]);
    const [first, second] = messages();
    expect(first.local).toBe('failed');
    expect(first.localImage?.errorText).toBe(
      '사진을 올리지 못했어요. 연결을 확인하고 다시 시도해 주세요.',
    );
    expect(second.local).toBe('processing');
  });

  it('retries a failed PUT once and succeeds', async () => {
    // given
    server();
    let tries = 0;
    put.mockImplementation(async () => {
      tries += 1;
      if (tries === 1) throw new Error('R2 PUT 500');
    });

    // when
    sendDmImages(client, ROOM, me, [asset(1)]);
    await settle();

    // then
    expect(tries).toBe(2);
    expect(messages()[0].local).toBe('processing');
  });

  it('shows the server message when starting is refused', async () => {
    // given
    server({
      [`POST /dm/rooms/${ROOM}/images`]: fail(
        403,
        'DM_CANNOT_SEND',
        '이 대화방에는 메시지를 보낼 수 없어요.',
      ),
    });

    // when
    sendDmImages(client, ROOM, me, [asset(1)]);
    await settle();

    // then
    const local = messages()[0];
    expect(local.local).toBe('failed');
    expect(local.localImage?.errorText).toBe('이 대화방에는 메시지를 보낼 수 없어요.');
    expect(put).not.toHaveBeenCalled();
  });

  it('shows the photo error text when preparing fails', async () => {
    // given
    server();
    prepare.mockRejectedValue(new PhotoError('사진을 불러오지 못했어요. 다른 사진을 골라 주세요.'));

    // when
    sendDmImages(client, ROOM, me, [asset(1)]);
    await settle();

    // then
    expect(messages()[0].local).toBe('failed');
    expect(messages()[0].localImage?.errorText).toBe(
      '사진을 불러오지 못했어요. 다른 사진을 골라 주세요.',
    );
  });

  it('shows the server message when complete finds the upload incomplete', async () => {
    // given
    server({
      'POST /dm/images/11/complete': fail(
        409,
        'DM_IMAGE_UPLOAD_INCOMPLETE',
        '사진이 아직 올라가지 않았어요. 다시 올려 주세요.',
      ),
    });

    // when
    sendDmImages(client, ROOM, me, [asset(1)]);
    await settle();

    // then
    expect(messages()[0].local).toBe('failed');
    expect(messages()[0].localImage?.errorText).toBe(
      '사진이 아직 올라가지 않았어요. 다시 올려 주세요.',
    );
  });
});

describe('queue edge cases', () => {
  it('skips a queued photo that was deleted before its turn', async () => {
    // given: 첫 장의 PUT이 걸려 있는 사이 둘째 장을 지운다.
    server();
    let finish: () => void = () => {};
    put.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    sendDmImages(client, ROOM, me, [asset(1), asset(2)]);
    await settle();
    discardDmImage(client, ROOM, messages()[1].clientMessageId as string);

    // when
    finish();
    await settle();

    // then
    expect(log).toEqual(['start 11', 'complete 11']);
    expect(prepare).toHaveBeenCalledTimes(1);
  });

  it('skips the PUT when the start reply has no address', async () => {
    // given: 같은 clientMessageId로 이미 올라간 사진이다.
    server({
      [`POST /dm/rooms/${ROOM}/images`]: ok({
        mediaId: 11,
        status: 'PROCESSING',
        url: null,
        headers: null,
        expiresAt: null,
      }),
    });

    // when
    sendDmImages(client, ROOM, me, [asset(1)]);
    await settle();

    // then
    expect(put).not.toHaveBeenCalled();
    expect(log).toEqual(['complete 11']);
    expect(messages()[0].local).toBe('processing');
  });
});

describe('after leaving the room', () => {
  const FIVE_MINUTES = 5 * 60 * 1000;

  /** 방 화면이 메시지 쿼리를 보다가 떠난다(관찰자가 없어지면 쿼리가 5분 뒤 지워질 수 있다). */
  function visitRoom() {
    const screen = new QueryObserver(client, { queryKey: dmKeys.messages(ROOM), enabled: false });
    return screen.subscribe(() => {});
  }

  function roomQuery() {
    return client.getQueryCache().find({ queryKey: dmKeys.messages(ROOM) });
  }

  it('keeps sending queued photos more than five minutes after leaving', async () => {
    // given: 첫 장의 PUT이 오래 걸리는 사이 방을 떠난다.
    server();
    let finish: () => void = () => {};
    put.mockImplementationOnce(
      (upload: { url: string }) =>
        new Promise<void>((resolve) => {
          finish = () => {
            log.push(`put ${upload.url.split('/').pop()?.split('.')[0]}`);
            resolve();
          };
        }),
    );
    const leave = visitRoom();
    sendDmImages(client, ROOM, me, [asset(1), asset(2), asset(3)]);
    await settle();
    leave();

    // when
    await jest.advanceTimersByTimeAsync(FIVE_MINUTES + 60_000);
    finish();
    await settle();

    // then
    expect(log).toEqual([
      'start 11',
      'put 11',
      'complete 11',
      'start 12',
      'put 12',
      'complete 12',
      'start 13',
      'put 13',
      'complete 13',
    ]);
    expect(messages().map((m) => m.local)).toEqual(['processing', 'processing', 'processing']);
  });

  it('lets the room cache go once the queue has drained', async () => {
    // given
    server();
    const leave = visitRoom();
    sendDmImages(client, ROOM, me, [asset(1)]);
    await settle();
    leave();

    // when
    await jest.advanceTimersByTimeAsync(FIVE_MINUTES + 60_000);

    // then
    expect(roomQuery()).toBeUndefined();
  });

  it('keeps a failed photo more than five minutes after leaving', async () => {
    // given
    server();
    put.mockRejectedValue(new Error('R2 PUT 500'));
    const leave = visitRoom();
    sendDmImages(client, ROOM, me, [asset(1)]);
    await settle();
    leave();

    // when
    await jest.advanceTimersByTimeAsync(FIVE_MINUTES + 60_000);

    // then
    expect(messages().map((m) => m.local)).toEqual(['failed']);
  });

  it('lets the room cache go once the failed photo is deleted', async () => {
    // given
    server();
    put.mockRejectedValue(new Error('R2 PUT 500'));
    const leave = visitRoom();
    sendDmImages(client, ROOM, me, [asset(1)]);
    await settle();
    leave();
    await jest.advanceTimersByTimeAsync(FIVE_MINUTES + 60_000);

    // when
    discardDmImage(client, ROOM, messages()[0].clientMessageId as string);
    await jest.advanceTimersByTimeAsync(FIVE_MINUTES + 60_000);

    // then
    expect(roomQuery()).toBeUndefined();
  });

  it('lets the room cache go once the failed photo is sent again', async () => {
    // given
    server();
    put
      .mockRejectedValueOnce(new Error('R2 PUT 500'))
      .mockRejectedValueOnce(new Error('R2 PUT 500'));
    const leave = visitRoom();
    sendDmImages(client, ROOM, me, [asset(1)]);
    await settle();
    leave();
    server({
      'GET /dm/images/11': ok({ mediaId: 11, status: 'UPLOADING', messageId: null, image: null }),
    });

    // when
    await retryDmImage(client, ROOM, messages()[0].clientMessageId as string);
    await settle();
    expect(messages()[0].local).toBe('processing');
    await jest.advanceTimersByTimeAsync(FIVE_MINUTES + 60_000);

    // then
    expect(roomQuery()).toBeUndefined();
  });

  it('does not keep the room cache from being removed and deletes prepared files of failed photos', async () => {
    // given: 실패한 사진은 다시 보내기용으로 준비한 파일을 남겨 둔다.
    server();
    put.mockRejectedValue(new Error('R2 PUT 500'));
    const leave = visitRoom();
    sendDmImages(client, ROOM, me, [asset(1)]);
    await settle();
    leave();
    expect(deleted).not.toHaveBeenCalled();

    // when: 로그아웃처럼 캐시를 지운다.
    client.removeQueries({ queryKey: dmKeys.all });

    // then
    expect(roomQuery()).toBeUndefined();
    expect(deleted).toHaveBeenCalledWith('file:///cache/1.jpg');
  });

  it('lets a new room cache go after the old one with a failed photo was removed', async () => {
    // given
    server();
    put.mockRejectedValue(new Error('R2 PUT 500'));
    sendDmImages(client, ROOM, me, [asset(1)]);
    await settle();
    client.removeQueries({ queryKey: dmKeys.all });

    // when: 다시 들어왔다 떠난다.
    client.setQueryData<RoomMessages>(dmKeys.messages(ROOM), {
      messages: [],
      cursor: null,
      syncedId: 0,
      syncedEpoch: 0,
    });
    await jest.advanceTimersByTimeAsync(FIVE_MINUTES + 60_000);

    // then
    expect(roomQuery()).toBeUndefined();
  });
});

describe('retryDmImage', () => {
  describe('when the start reply never arrived', () => {
    /** 시작 응답을 받지 못해 mediaId 없이 실패한 사진 하나. 그 뒤 시작 요청에는 replies를 차례로 답한다. */
    async function failedWithoutMediaId(...replies: (() => Reply)[]) {
      let calls = 0;
      const api = server({
        [`POST /dm/rooms/${ROOM}/images`]: () => {
          calls += 1;
          if (calls === 1) throw new TypeError('Network request failed');
          return (replies[calls - 2] ?? replies[replies.length - 1])();
        },
      });
      sendDmImages(client, ROOM, me, [asset(1)]);
      await settle();
      const failed = messages()[0];
      expect(failed.local).toBe('failed');
      expect(failed.localImage?.mediaId).toBeUndefined();
      return { api, failed };
    }

    const starts = (api: ReturnType<typeof server>) =>
      api.calls.filter((call) => call.path === `/dm/rooms/${ROOM}/images`);
    const startedId = (api: ReturnType<typeof server>, index: number) =>
      (starts(api)[index].body as { clientMessageId: string }).clientMessageId;

    it('starts again with the same clientMessageId without preparing again', async () => {
      // given
      const { api, failed } = await failedWithoutMediaId(startReplies());

      // when
      void retryDmImage(client, ROOM, failed.clientMessageId as string);
      expect(messages()[0].local).toBe('uploading');
      await settle();

      // then
      expect(starts(api)).toHaveLength(2);
      expect(startedId(api, 1)).toBe(failed.clientMessageId);
      expect(messages()[0].clientMessageId).toBe(failed.clientMessageId);
      expect(prepare).toHaveBeenCalledTimes(1);
      expect(messages()[0].local).toBe('processing');
      expect(messages()[0].localImage?.errorText).toBeUndefined();
    });

    it('stays failed with the server message when the start is refused again', async () => {
      // given
      const { api, failed } = await failedWithoutMediaId(() =>
        fail(403, 'DM_CANNOT_SEND', '이 대화방에는 메시지를 보낼 수 없어요.'),
      );

      // when
      await retryDmImage(client, ROOM, failed.clientMessageId as string);
      await settle();

      // then
      expect(starts(api)).toHaveLength(2);
      expect(startedId(api, 1)).toBe(failed.clientMessageId);
      expect(messages()[0].local).toBe('failed');
      expect(messages()[0].localImage?.errorText).toBe('이 대화방에는 메시지를 보낼 수 없어요.');
      expect(put).toHaveBeenCalledTimes(0);
    });

    it('stays failed with the network text when the start fails again', async () => {
      // given
      const { api, failed } = await failedWithoutMediaId(() => {
        throw new TypeError('Network request failed');
      });

      // when
      await retryDmImage(client, ROOM, failed.clientMessageId as string);
      await settle();

      // then
      expect(starts(api)).toHaveLength(2);
      expect(messages()[0].local).toBe('failed');
      expect(messages()[0].clientMessageId).toBe(failed.clientMessageId);
      expect(messages()[0].localImage?.errorText).toBe(
        '네트워크 연결을 확인한 뒤 다시 시도해 주세요.',
      );
    });

    it.each(['FAILED', 'REMOVED'])(
      'sends again with a new clientMessageId when the started photo is %s',
      async (value) => {
        // given
        const fresh = startReplies();
        let replayed = false;
        const { api, failed } = await failedWithoutMediaId(() => {
          if (replayed) return fresh();
          replayed = true;
          return ok({ mediaId: 21, status: value, url: null, headers: null, expiresAt: null });
        });

        // when
        await retryDmImage(client, ROOM, failed.clientMessageId as string);
        await settle();

        // then
        expect(starts(api)).toHaveLength(3);
        expect(startedId(api, 1)).toBe(failed.clientMessageId);
        expect(startedId(api, 2)).not.toBe(failed.clientMessageId);
        expect(messages()[0].clientMessageId).toBe(startedId(api, 2));
        expect(api.calls.some((call) => call.path === '/dm/images/21/complete')).toBe(false);
        expect(prepare).toHaveBeenCalledTimes(1);
        expect(messages()[0].local).toBe('processing');
      },
    );
  });

  describe('when the server already has the photo', () => {
    /** complete 응답을 받지 못해 mediaId 11을 가진 채 실패한 사진 하나. */
    async function failedAfterComplete(status: () => Reply) {
      let lost = true;
      const api = server({
        'POST /dm/images/11/complete': () => {
          if (lost) throw new TypeError('Network request failed');
          return completeReply(11)();
        },
        'GET /dm/images/11': status,
      });
      sendDmImages(client, ROOM, me, [asset(1)]);
      await settle();
      lost = false;
      const failed = messages()[0];
      expect(failed.local).toBe('failed');
      expect(failed.localImage?.mediaId).toBe(11);
      return { api, failed };
    }

    const starts = (api: ReturnType<typeof server>) =>
      api.calls.filter((call) => call.path === `/dm/rooms/${ROOM}/images`);

    it.each(['PROCESSING', 'READY'])(
      'goes back to processing with the same clientMessageId when the photo is %s',
      async (value) => {
        // given
        const { api, failed } = await failedAfterComplete(() =>
          ok({ mediaId: 11, status: value, messageId: null, image: null }),
        );

        // when
        await retryDmImage(client, ROOM, failed.clientMessageId as string);
        await settle();

        // then
        expect(starts(api)).toHaveLength(1);
        const local = messages()[0];
        expect(local.local).toBe('processing');
        expect(local.clientMessageId).toBe(failed.clientMessageId);
        expect(local.localImage?.mediaId).toBe(11);
        expect(local.localImage?.errorText).toBeUndefined();
        expect(deleted).toHaveBeenCalledWith('file:///cache/1.jpg');
      },
    );

    it('removes the local photo and leaves it to catch-up when it is already posted', async () => {
      // given
      const { api, failed } = await failedAfterComplete(() =>
        ok({ mediaId: 11, status: 'READY', messageId: 99, image: null }),
      );

      // when
      await retryDmImage(client, ROOM, failed.clientMessageId as string);
      await settle();

      // then
      expect(starts(api)).toHaveLength(1);
      expect(messages()).toEqual([]);
    });

    it('uploads again with the same clientMessageId when the upload never arrived', async () => {
      // given
      const { api, failed } = await failedAfterComplete(() =>
        ok({ mediaId: 11, status: 'UPLOADING', messageId: null, image: null }),
      );

      // when
      await retryDmImage(client, ROOM, failed.clientMessageId as string);
      await settle();

      // then
      expect(starts(api)).toHaveLength(2);
      expect((starts(api)[1].body as { clientMessageId: string }).clientMessageId).toBe(
        failed.clientMessageId,
      );
      expect(messages()[0].local).toBe('processing');
    });

    it.each([
      ['FAILED', () => ok({ mediaId: 11, status: 'FAILED', messageId: null, image: null })],
      ['REMOVED', () => ok({ mediaId: 11, status: 'REMOVED', messageId: null, image: null })],
      ['missing', () => fail(404, 'COMMON_NOT_FOUND', '찾을 수 없어요.')],
    ])('sends again with a new clientMessageId when the photo is %s', async (_, status) => {
      // given
      const { api, failed } = await failedAfterComplete(status);

      // when
      await retryDmImage(client, ROOM, failed.clientMessageId as string);
      await settle();

      // then
      expect(starts(api)).toHaveLength(2);
      const retried = (starts(api)[1].body as { clientMessageId: string }).clientMessageId;
      expect(retried).not.toBe(failed.clientMessageId);
      expect(messages()[0].clientMessageId).toBe(retried);
      expect(messages()[0].local).toBe('processing');
    });

    it('stays failed with the error text when the status cannot be checked', async () => {
      // given
      const { api, failed } = await failedAfterComplete(() => {
        throw new TypeError('Network request failed');
      });

      // when
      await retryDmImage(client, ROOM, failed.clientMessageId as string);
      await settle();

      // then
      expect(starts(api)).toHaveLength(1);
      expect(messages()[0].local).toBe('failed');
      expect(messages()[0].clientMessageId).toBe(failed.clientMessageId);
      expect(messages()[0].localImage?.errorText).toBe(
        '네트워크 연결을 확인한 뒤 다시 시도해 주세요.',
      );
    });
  });
});

describe('discardDmImage', () => {
  it('removes the local bubble and deletes the prepared file', async () => {
    // given
    server();
    put.mockRejectedValue(new Error('R2 PUT 500'));
    sendDmImages(client, ROOM, me, [asset(1)]);
    await settle();
    const failed = messages()[0];

    // when
    discardDmImage(client, ROOM, failed.clientMessageId as string);

    // then
    expect(messages()).toEqual([]);
    expect(deleted).toHaveBeenCalledWith('file:///cache/1.jpg');
  });
});

describe('markDmImageFailed', () => {
  it('fails the matching local photo with the send failure text', async () => {
    // given
    server();
    sendDmImages(client, ROOM, me, [asset(1)]);
    await settle();

    // when
    markDmImageFailed(client, ROOM, messages()[0].clientMessageId as string);

    // then
    expect(messages()[0].local).toBe('failed');
    expect(messages()[0].localImage?.errorText).toBe('사진을 보내지 못했어요');
  });
});

describe('checkPendingDmImages', () => {
  async function threeProcessing() {
    sendDmImages(client, ROOM, me, [asset(1), asset(2), asset(3)]);
    await settle();
    expect(messages().map((m) => m.local)).toEqual(['processing', 'processing', 'processing']);
  }

  it('fails FAILED and missing photos and leaves processing ones', async () => {
    // given
    const status = (mediaId: number, value: string) =>
      ok({ mediaId, status: value, messageId: null, image: null });
    server({
      'GET /dm/images/11': status(11, 'FAILED'),
      'GET /dm/images/12': fail(404, 'COMMON_NOT_FOUND', '찾을 수 없어요.'),
      'GET /dm/images/13': status(13, 'PROCESSING'),
    });
    await threeProcessing();

    // when
    await checkPendingDmImages(client, ROOM);

    // then
    expect(messages().map((m) => m.local)).toEqual(['failed', 'failed', 'processing']);
    expect(messages()[0].localImage?.errorText).toBe('사진을 보내지 못했어요');
  });

  it('fails REMOVED photos and keeps READY ones for catch-up', async () => {
    // given
    const status = (mediaId: number, value: string) =>
      ok({ mediaId, status: value, messageId: value === 'READY' ? 99 : null, image: null });
    server({
      'GET /dm/images/11': status(11, 'REMOVED'),
      'GET /dm/images/12': status(12, 'READY'),
    });
    sendDmImages(client, ROOM, me, [asset(1), asset(2)]);
    await settle();

    // when
    await checkPendingDmImages(client, ROOM);

    // then
    expect(messages().map((m) => m.local)).toEqual(['failed', 'processing']);
  });
});

describe('server message', () => {
  it('replaces the local photo with the same clientMessageId', async () => {
    // given
    server();
    sendDmImages(client, ROOM, me, [asset(1)]);
    await settle();
    const local = messages()[0];
    const posted: DmMessageResponse = {
      id: 50,
      roomId: ROOM,
      type: 'IMAGE',
      sender: me,
      body: null,
      system: null,
      status: 'VISIBLE',
      clientMessageId: local.clientMessageId,
      createdAt: '2026-12-01T03:00:00Z',
      image: {
        mediaId: 11,
        width: 1080,
        height: 810,
        largeUrl: 'https://r2.test/dm/l.webp',
        smallUrl: 'https://r2.test/dm/s.webp',
        urlExpiresAt: '2026-12-01T04:00:00Z',
      },
    };

    // when
    const merged = mergeMessages(messages(), [posted]);

    // then
    expect(merged).toEqual([posted]);
  });
});
