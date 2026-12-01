import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useCursorQuery } from '@/hooks/use-cursor-query';
import { useRole } from '@/hooks/use-role';
import { useSubmit } from '@/hooks/use-submit';
import { dmApi } from '@/lib/dm-api';
import { notifyError } from '@/lib/haptics';

export const dmKeys = {
  all: ['dm'] as const,
  rooms: ['dm', 'rooms'] as const,
  /** 모든 방 정보(`room(id)`)의 접두사. */
  roomPrefix: ['dm', 'room'] as const,
  room: (id: number) => ['dm', 'room', id] as const,
  messages: (id: number) => ['dm', 'messages', id] as const,
  unreadCount: ['dm', 'unread-count'] as const,
  users: (nickname: string) => ['dm', 'users', nickname] as const,
};

/** 대화 목록. 커서로 20개씩. */
export function useDmRooms() {
  const role = useRole();
  return useCursorQuery(dmKeys.rooms, (cursor) => dmApi.rooms(cursor), role !== null);
}

export function useDmRoom(id: number | null) {
  const role = useRole();
  return useQuery({
    queryKey: dmKeys.room(id ?? 0),
    queryFn: () => dmApi.room(id as number),
    enabled: role !== null && id !== null,
  });
}

export function useDmUnreadCount(enabled = true) {
  const role = useRole();
  return useQuery({
    queryKey: dmKeys.unreadCount,
    queryFn: dmApi.unreadCount,
    enabled: role !== null && enabled,
  });
}

/** 2자 미만이면 부르지 않는다. 디바운스는 화면에서 한다. */
export function useUserSearch(nickname: string) {
  const role = useRole();
  const keyword = nickname.trim();
  return useQuery({
    queryKey: dmKeys.users(keyword),
    queryFn: () => dmApi.searchUsers(keyword),
    enabled: role !== null && keyword.length >= 2,
  });
}

/**
 * 나가거나 차단해 더는 볼 수 없는 방의 캐시를 지운다. 같은 방 id로 다시 열리면(1:1 다시 열기·재초대)
 * 예전 대화를 이어 붙이지 않고 첫 페이지부터 새로 받는다.
 */
export function forgetDmRoom(client: QueryClient, id: number) {
  client.removeQueries({ queryKey: dmKeys.messages(id), exact: true });
  client.removeQueries({ queryKey: dmKeys.room(id), exact: true });
}

function useDmMutation<TData, TVariables>(
  send: (variables: TVariables) => Promise<TData>,
  invalidate: (variables: TVariables, data: TData) => readonly (readonly unknown[])[],
  succeeded?: (client: QueryClient) => void,
) {
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: send,
    onError: notifyError,
    onSuccess: (data, variables) => {
      succeeded?.(client);
      for (const queryKey of invalidate(variables, data)) {
        void client.invalidateQueries({ queryKey });
      }
    },
  });
  return { ...mutation, submit: useSubmit(mutation) };
}

export function useOpenDirect() {
  return useDmMutation(dmApi.openDirect, () => [dmKeys.rooms]);
}

export function useCreateGroup() {
  return useDmMutation(dmApi.createGroup, () => [dmKeys.rooms]);
}

export function useRenameRoom(id: number) {
  return useDmMutation(
    (title: string | null) => dmApi.rename(id, title),
    () => [dmKeys.rooms, dmKeys.room(id), dmKeys.messages(id)],
  );
}

export function useInvite(id: number) {
  return useDmMutation(
    (userIds: number[]) => dmApi.invite(id, userIds),
    () => [dmKeys.rooms, dmKeys.room(id), dmKeys.messages(id)],
  );
}

export function useLeaveRoom(id: number) {
  return useDmMutation(
    () => dmApi.leave(id).then(() => true),
    () => [dmKeys.rooms, dmKeys.unreadCount],
    (client) => forgetDmRoom(client, id),
  );
}

export function useSetMuted(id: number) {
  return useDmMutation(
    (muted: boolean) => dmApi.setMuted(id, muted).then(() => true),
    () => [dmKeys.rooms, dmKeys.room(id)],
  );
}
