/**
 * DM 사진 보내기 큐. 앱 전체에 하나이고 한 번에 한 장씩 차례로 올린다(여러 장을 동시에 Skia로 처리하면 메모리가 위험).
 * 방 화면을 떠나도 계속한다. 말풍선은 방 메시지 캐시(`dmKeys.messages`)의 로컬 메시지(음수 id)로 보여 준다.
 * 방 화면이 없으면 그 캐시는 관찰자가 없어 5분 뒤 지워지므로, 작업마다 꺼진 관찰자를 하나 붙여 끝날 때까지 지킨다.
 *
 * 한 장: 준비(`prepareDmPhoto`) → 시작 → R2 PUT(진행률, 실패하면 한 번 더) → complete → 'processing'.
 * 게시되면 같은 clientMessageId의 서버 메시지가 들어와 `mergeMessages`가 로컬을 지운다.
 * 임시 말풍선은 메모리 캐시에만 있어 앱을 끄면 사라진다.
 */
import type { ImagePickerAsset } from 'expo-image-picker';

import { QueryObserver, type QueryClient } from '@tanstack/react-query';

import { dmKeys } from '@/hooks/use-dm';
import type { RoomMessages } from '@/hooks/use-room-messages';
import { ApiError } from '@/lib/api-error';
import { newClientMessageId } from '@/lib/client-message-id';
import { dmApi } from '@/lib/dm-api';
import { nextLocalMessageId, type LocalImage, type LocalMessage } from '@/lib/dm-messages';
import { errorMessage } from '@/lib/error-message';
import { putFile } from '@/lib/upload-media';
import { deleteQuietly, PhotoError, prepareDmPhoto, type PreparedPhoto } from '@/lib/upload-photos';
import type { DmSenderResponse } from '@/types/api/dm';

/** 한 번에 고를 수 있는 사진 수. */
export const DM_IMAGE_PICK_LIMIT = 10;

const SEND_FAILED = '사진을 보내지 못했어요';
const UPLOAD_FAILED = '사진을 올리지 못했어요. 연결을 확인하고 다시 시도해 주세요.';

interface Job {
  client: QueryClient;
  roomId: number;
  clientMessageId: string;
  /** 방 캐시를 지키던 관찰자를 뗀다. 작업이 어떻게 끝나든 부른다. */
  release: () => void;
}

const queue: Job[] = [];
let running = false;
/** 준비한 파일의 크기 등. 다시 보낼 때 준비를 건너뛰려고 둔다. 키는 준비한 파일 uri. */
const preparedFiles = new Map<string, PreparedPhoto>();

function isLocal(message: LocalMessage, clientMessageId: string) {
  return message.id < 0 && message.clientMessageId === clientMessageId && !!message.localImage;
}

function findLocal(client: QueryClient, roomId: number, clientMessageId: string) {
  return client
    .getQueryData<RoomMessages>(dmKeys.messages(roomId))
    ?.messages.find((message) => isLocal(message, clientMessageId));
}

function updateLocal(
  client: QueryClient,
  roomId: number,
  clientMessageId: string,
  change: (message: LocalMessage, image: LocalImage) => LocalMessage,
) {
  client.setQueryData<RoomMessages>(dmKeys.messages(roomId), (prev) =>
    prev
      ? {
          ...prev,
          messages: prev.messages.map((message) =>
            isLocal(message, clientMessageId) && message.localImage
              ? change(message, message.localImage)
              : message,
          ),
        }
      : prev,
  );
}

function forgetPrepared(uri: string | undefined) {
  if (!uri) return;
  preparedFiles.delete(uri);
  deleteQuietly(uri);
}

/** 방 캐시가 지워지면 남은 로컬 사진의 준비한 파일도 지운다(실패한 사진은 다시 보내기용으로 남겨 두므로). */
const watchedClients = new WeakSet<QueryClient>();

function watchRemoval(client: QueryClient) {
  if (watchedClients.has(client)) return;
  watchedClients.add(client);
  client.getQueryCache().subscribe((event) => {
    if (event.type !== 'removed') return;
    const [scope, kind] = event.query.queryKey;
    if (scope !== dmKeys.all[0] || kind !== 'messages') return;
    const data = event.query.state.data as RoomMessages | undefined;
    for (const message of data?.messages ?? []) {
      if (message.id < 0) forgetPrepared(message.localImage?.preparedUri);
    }
  });
}

/** 방 캐시에 꺼진 관찰자를 붙여 관찰자 없음으로 지워지지 않게 한다. 조회는 일으키지 않는다. */
function keepRoomCache(client: QueryClient, roomId: number): () => void {
  watchRemoval(client);
  const observer = new QueryObserver(client, { queryKey: dmKeys.messages(roomId), enabled: false });
  return observer.subscribe(() => {});
}

function enqueue(client: QueryClient, roomId: number, clientMessageId: string) {
  queue.push({ client, roomId, clientMessageId, release: keepRoomCache(client, roomId) });
  if (!running) void drain();
}

async function drain() {
  running = true;
  try {
    for (let job = queue.shift(); job; job = queue.shift()) {
      try {
        await run(job);
      } finally {
        job.release();
      }
    }
  } finally {
    running = false;
  }
}

/** PUT을 한 번, 실패하면 한 번 더. 또 실패하면 사진 오류 문구로 던진다. */
async function putWithRetry(
  upload: { url: string; headers: Record<string, string> },
  prepared: PreparedPhoto,
  onSent: (bytes: number) => void,
) {
  const file = { uri: prepared.uri, byteSize: prepared.byteSize };
  try {
    try {
      await putFile(upload, file, onSent);
    } catch {
      onSent(0);
      await putFile(upload, file, onSent);
    }
  } catch {
    throw new PhotoError(UPLOAD_FAILED);
  }
}

async function run({ client, roomId, clientMessageId }: Job) {
  const start = findLocal(client, roomId, clientMessageId);
  // 그 사이 지웠거나 방 캐시가 사라졌다.
  if (!start?.localImage) return;
  const exists = () => findLocal(client, roomId, clientMessageId) !== undefined;
  const update = (change: (message: LocalMessage, image: LocalImage) => LocalMessage) =>
    updateLocal(client, roomId, clientMessageId, change);

  let file = start.localImage.preparedUri
    ? preparedFiles.get(start.localImage.preparedUri)
    : undefined;
  try {
    if (!file) {
      const { assetUri, width, height } = start.localImage;
      file = await prepareDmPhoto({ uri: assetUri, width, height });
      preparedFiles.set(file.uri, file);
      if (!exists()) {
        forgetPrepared(file.uri);
        return;
      }
      const ready = file;
      update((message, image) => ({
        ...message,
        localImage: { ...image, preparedUri: ready.uri, width: ready.width, height: ready.height },
      }));
    }
    const prepared = file;

    const upload = await dmApi.startImage(roomId, {
      clientMessageId,
      contentType: 'image/jpeg',
      byteSize: prepared.byteSize,
    });
    if (!exists()) {
      forgetPrepared(prepared.uri);
      return;
    }
    update((message, image) => ({ ...message, localImage: { ...image, mediaId: upload.mediaId } }));

    // 주소가 없으면 이미 올라간 사진이다(같은 clientMessageId로 다시 시작). complete가 지금 상태를 돌려준다.
    if (upload.url) {
      await putWithRetry({ url: upload.url, headers: upload.headers ?? {} }, prepared, (sent) =>
        update((message, image) => ({
          ...message,
          localImage: { ...image, progress: Math.min(1, sent / prepared.byteSize) },
        })),
      );
    }

    const status = await dmApi.completeImage(upload.mediaId);
    // 서버가 업로드를 받았으니 준비한 파일은 더 쓰지 않는다(게시되면 서버 메시지가 말풍선을 대신한다).
    forgetPrepared(prepared.uri);
    const dropped = status.status === 'FAILED' || status.status === 'REMOVED';
    update((message, image) => ({
      ...message,
      local: dropped ? 'failed' : 'processing',
      localImage: {
        ...image,
        progress: 1,
        mediaId: status.mediaId,
        preparedUri: undefined,
        errorText: dropped ? SEND_FAILED : undefined,
      },
    }));
  } catch (error) {
    const text = error instanceof PhotoError ? error.message : errorMessage(error);
    update((message, image) => ({
      ...message,
      local: 'failed',
      localImage: { ...image, errorText: text },
    }));
  }
}

/** 고른 순서대로 로컬 사진 말풍선을 바로 캐시 끝에 넣고 큐에 올린다. */
export function sendDmImages(
  client: QueryClient,
  roomId: number,
  me: DmSenderResponse,
  assets: ImagePickerAsset[],
): void {
  const locals: LocalMessage[] = assets.map((asset) => ({
    id: nextLocalMessageId(),
    roomId,
    type: 'IMAGE',
    sender: { id: me.id, nickname: me.nickname, avatarUrl: me.avatarUrl },
    body: null,
    system: null,
    status: 'VISIBLE',
    clientMessageId: newClientMessageId(),
    createdAt: new Date().toISOString(),
    image: null,
    local: 'uploading',
    localImage: {
      uri: asset.uri,
      width: asset.width,
      height: asset.height,
      progress: 0,
      assetUri: asset.uri,
    },
  }));
  client.setQueryData<RoomMessages>(dmKeys.messages(roomId), (prev) =>
    prev ? { ...prev, messages: [...prev.messages, ...locals] } : prev,
  );
  for (const local of locals) {
    enqueue(client, roomId, local.clientMessageId as string);
  }
}

/** 새 clientMessageId로 처음부터 다시 보낸다. 준비한 파일이 남아 있으면 그것을 쓴다. */
export function retryDmImage(client: QueryClient, roomId: number, clientMessageId: string): void {
  const failed = findLocal(client, roomId, clientMessageId);
  if (failed?.local !== 'failed') return;
  const next = newClientMessageId();
  updateLocal(client, roomId, clientMessageId, (message, image) => ({
    ...message,
    clientMessageId: next,
    local: 'uploading',
    localImage: { ...image, progress: 0, mediaId: undefined, errorText: undefined },
  }));
  enqueue(client, roomId, next);
}

/** 로컬 사진 말풍선을 지우고 준비한 파일도 지운다. */
export function discardDmImage(client: QueryClient, roomId: number, clientMessageId: string): void {
  const local = findLocal(client, roomId, clientMessageId);
  if (!local) return;
  client.setQueryData<RoomMessages>(dmKeys.messages(roomId), (prev) =>
    prev
      ? { ...prev, messages: prev.messages.filter((message) => !isLocal(message, clientMessageId)) }
      : prev,
  );
  forgetPrepared(local.localImage?.preparedUri);
}

/** 서버가 사진을 버렸다(`dm.image.failed` 등). 그 로컬 말풍선을 실패로 바꾼다. */
export function markDmImageFailed(
  client: QueryClient,
  roomId: number,
  clientMessageId: string,
): void {
  updateLocal(client, roomId, clientMessageId, (message, image) => ({
    ...message,
    local: 'failed',
    localImage: { ...image, errorText: SEND_FAILED },
  }));
}

/**
 * 처리 중인 내 사진의 상태를 다시 묻는다(연결이 끊긴 사이 실패 이벤트를 놓쳤을 수 있다).
 * FAILED·REMOVED·404면 실패로 바꾸고, READY·게시됨이면 그대로 둔다(빈 곳 채우기가 메시지를 가져온다).
 */
export async function checkPendingDmImages(client: QueryClient, roomId: number): Promise<void> {
  const pending = (
    client.getQueryData<RoomMessages>(dmKeys.messages(roomId))?.messages ?? []
  ).filter(
    (message) =>
      message.id < 0 && message.local === 'processing' && message.localImage?.mediaId !== undefined,
  );
  await Promise.all(
    pending.map(async (message) => {
      const clientMessageId = message.clientMessageId as string;
      try {
        const status = await dmApi.image(message.localImage?.mediaId as number);
        if (status.status === 'FAILED' || status.status === 'REMOVED') {
          markDmImageFailed(client, roomId, clientMessageId);
        }
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) {
          markDmImageFailed(client, roomId, clientMessageId);
        }
        // 그 밖의 오류는 다음 확인 때 다시 묻는다.
      }
    }),
  );
}
