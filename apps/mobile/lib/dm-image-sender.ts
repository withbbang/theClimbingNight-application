/**
 * DM 사진 보내기 큐. 앱 전체에 하나이고 한 번에 한 장씩 차례로 올린다(여러 장을 동시에 Skia로 처리하면 메모리가 위험).
 * 방 화면을 떠나도 계속한다. 말풍선은 방 메시지 캐시(`dmKeys.messages`)의 로컬 메시지(음수 id)로 보여 준다.
 * 방 화면이 없으면 그 캐시는 관찰자가 없어 5분 뒤 지워지므로, 작업마다 꺼진 관찰자를 하나 붙여 끝날 때까지 지킨다.
 * 실패한 사진이 남은 방도 다시 보내기·삭제를 고를 때까지 같은 방법으로 지킨다. 캐시를 직접 지우는 것(로그아웃)은 막지 않는다.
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
import type { DmImageStatusResponse, DmSenderResponse } from '@/types/api/dm';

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

/** 실패한 사진이 남은 방의 캐시를 지키는 관찰자를 떼는 함수. 클라이언트·방마다 하나. */
const failedKeepers = new WeakMap<QueryClient, Map<number, () => void>>();

/** 방 캐시가 지워지면 남은 로컬 사진의 준비한 파일도 지운다(실패한 사진은 다시 보내기용으로 남겨 두므로). */
const watchedClients = new WeakSet<QueryClient>();

function watchRemoval(client: QueryClient) {
  if (watchedClients.has(client)) return;
  watchedClients.add(client);
  client.getQueryCache().subscribe((event) => {
    if (event.type !== 'removed') return;
    const [scope, kind, roomId] = event.query.queryKey;
    if (scope !== dmKeys.all[0] || kind !== 'messages') return;
    // 지워진 쿼리에 붙은 관찰자는 새로 만든 같은 키의 캐시를 지키지 못하니 뗀다.
    failedKeepers.get(client)?.get(roomId as number)?.();
    const data = event.query.state.data as RoomMessages | undefined;
    for (const message of data?.messages ?? []) {
      if (message.id < 0) forgetPrepared(message.localImage?.preparedUri);
    }
  });
}

/** 방 캐시에 꺼진 관찰자를 붙여 관찰자 없음으로 지워지지 않게 한다. 조회는 일으키지 않는다. */
function keepRoomCache(
  client: QueryClient,
  roomId: number,
  onChange: (data: RoomMessages | undefined) => void = () => {},
): () => void {
  watchRemoval(client);
  const observer = new QueryObserver<RoomMessages>(client, {
    queryKey: dmKeys.messages(roomId),
    enabled: false,
  });
  return observer.subscribe((result) => onChange(result.data));
}

function hasFailedPhoto(data: RoomMessages | undefined) {
  return !!data?.messages.some(
    (message) => message.id < 0 && message.local === 'failed' && !!message.localImage,
  );
}

/** 방에 실패한 사진이 있으면 캐시를 지키고, 없어지면(다시 보내기·삭제·서버 메시지) 놓는다. */
function syncFailedKeeper(client: QueryClient, roomId: number) {
  let keepers = failedKeepers.get(client);
  if (!keepers) {
    keepers = new Map();
    failedKeepers.set(client, keepers);
  }
  const room = keepers;
  const failed = hasFailedPhoto(client.getQueryData<RoomMessages>(dmKeys.messages(roomId)));
  const current = room.get(roomId);
  if (!failed) {
    current?.();
    return;
  }
  if (current) return;
  let unsubscribe: (() => void) | null = null;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    if (room.get(roomId) === release) room.delete(roomId);
    unsubscribe?.();
  };
  room.set(roomId, release);
  unsubscribe = keepRoomCache(client, roomId, (data) => {
    if (!hasFailedPhoto(data)) release();
  });
  if (released) unsubscribe();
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
        // 실패로 끝났으면 실패 관찰자를 먼저 붙이고 작업 관찰자를 뗀다.
        syncFailedKeeper(job.client, job.roomId);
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
    // 같은 clientMessageId로 다시 시작했는데 서버가 이미 버린 사진이면 이어 갈 수 없다. 새 clientMessageId로 보낸다.
    if (!upload.url && (upload.status === 'FAILED' || upload.status === 'REMOVED')) {
      sendAgain(client, roomId, clientMessageId);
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
      previewWidth: asset.width,
      previewHeight: asset.height,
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
function sendAgain(client: QueryClient, roomId: number, clientMessageId: string) {
  const next = newClientMessageId();
  updateLocal(client, roomId, clientMessageId, (message, image) => ({
    ...message,
    clientMessageId: next,
    local: 'uploading',
    localImage: { ...image, progress: 0, mediaId: undefined, errorText: undefined },
  }));
  enqueue(client, roomId, next);
}

/**
 * 실패한 사진을 다시 보낸다. mediaId가 없으면(시작 응답을 놓쳤거나 시작 전 실패) 같은 clientMessageId로 다시 시작한다.
 * 서버에 사진이 있으면(complete 응답만 놓친 경우 등) 먼저 상태를 물어 두 번 게시하지 않는다.
 * 처리 중·게시 전 READY면 처리 중으로 되돌리고, 이미 게시됐으면 로컬을 지워 빈 곳 채우기에 맡긴다.
 * 업로드가 덜 됐으면 같은 clientMessageId로 다시 올리고, 버려졌거나 없으면 새 clientMessageId로 보낸다.
 */
export async function retryDmImage(
  client: QueryClient,
  roomId: number,
  clientMessageId: string,
): Promise<void> {
  const failed = findLocal(client, roomId, clientMessageId);
  if (failed?.local !== 'failed') return;
  const mediaId = failed.localImage?.mediaId;
  if (mediaId === undefined) {
    // 시작 응답을 못 받았을 수 있다(서버에는 행이 있음). 새 clientMessageId로 시작하면 그 행이 고아로 남으니,
    // 같은 clientMessageId로 다시 시작해 서버가 같은 행을 돌려주게 한다. 행이 없으면 그대로 새로 만든다.
    updateLocal(client, roomId, clientMessageId, (message, image) => ({
      ...message,
      local: 'uploading',
      localImage: { ...image, progress: 0, errorText: undefined },
    }));
    enqueue(client, roomId, clientMessageId);
    return;
  }
  // 묻는 동안은 실패 관찰자 대신 이 관찰자가 캐시를 지킨다.
  const release = keepRoomCache(client, roomId);
  updateLocal(client, roomId, clientMessageId, (message, image) => ({
    ...message,
    local: 'uploading',
    localImage: { ...image, progress: 0, errorText: undefined },
  }));
  try {
    let status: DmImageStatusResponse | null;
    try {
      status = await dmApi.image(mediaId);
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 404)) {
        const text = errorMessage(error);
        updateLocal(client, roomId, clientMessageId, (message, image) => ({
          ...message,
          local: 'failed',
          localImage: { ...image, errorText: text },
        }));
        syncFailedKeeper(client, roomId);
        return;
      }
      status = null;
    }
    // 묻는 사이 지웠거나 서버 메시지가 들어와 로컬이 사라졌다.
    const local = findLocal(client, roomId, clientMessageId);
    if (local?.local !== 'uploading') return;
    if (status?.messageId != null) {
      discardDmImage(client, roomId, clientMessageId);
    } else if (status?.status === 'PROCESSING' || status?.status === 'READY') {
      forgetPrepared(local.localImage?.preparedUri);
      updateLocal(client, roomId, clientMessageId, (message, image) => ({
        ...message,
        local: 'processing',
        localImage: { ...image, progress: 1, preparedUri: undefined },
      }));
    } else if (status?.status === 'UPLOADING') {
      enqueue(client, roomId, clientMessageId);
    } else {
      sendAgain(client, roomId, clientMessageId);
    }
  } finally {
    release();
  }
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
  syncFailedKeeper(client, roomId);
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
  syncFailedKeeper(client, roomId);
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
