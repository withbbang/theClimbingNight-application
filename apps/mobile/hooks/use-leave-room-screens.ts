import { useCallback } from 'react';

import { useNavigation, useRouter } from 'expo-router';

/** 루트 스택의 라우트 이름. app/ 아래 파일 경로에서 나온다. */
const LIST = 'dm/index';
const ROOM_SCREENS = ['dm/[id]/index', 'dm/[id]/info'];
const PROFILE = 'users/[id]';

interface StackRoute {
  key?: string;
  name: string;
  params?: object;
}

interface StackState {
  index: number;
  routes: readonly StackRoute[];
}

const idOf = (route: StackRoute) => {
  const id = (route.params as { id?: unknown } | undefined)?.id;
  return id === undefined ? null : String(id);
};

/**
 * 나가거나 차단한 방의 화면(방·방 정보)과, 차단했으면 그 사람의 프로필을 스택에서 빼고 대화 목록을 맨 위에 둔다.
 * 목록이 이미 스택에 있으면 그 위를 걷어 내고, 없으면 남은 화면 위에 목록을 놓는다.
 * 그래서 목록에서 뒤로 가도 떠난 방으로 돌아가지 않는다.
 */
export function withoutRoom<S extends StackState>(
  state: S,
  roomId: number,
  blockedUserId?: number,
): S {
  const active = state.routes.slice(0, state.index + 1);
  const kept = active.filter((route) => {
    if (ROOM_SCREENS.includes(route.name)) {
      return idOf(route) !== String(roomId);
    }
    if (blockedUserId !== undefined && route.name === PROFILE) {
      return idOf(route) !== String(blockedUserId);
    }
    return true;
  });
  const list = kept.findLastIndex((route) => route.name === LIST);
  const routes = list >= 0 ? kept.slice(0, list + 1) : [...kept, { name: LIST, params: {} }];
  return { ...state, routes, index: routes.length - 1 };
}

/** 방을 떠난 뒤 대화 목록으로 간다. 스택 상태를 못 읽으면 목록으로 되돌아가기만 한다. */
export function useLeaveRoomScreens() {
  const navigation = useNavigation();
  const router = useRouter();
  return useCallback(
    (roomId: number, blockedUserId?: number) => {
      const state = navigation.getState();
      if (!state) {
        router.dismissTo('/dm');
        return;
      }
      navigation.dispatch({ type: 'RESET', payload: withoutRoom(state, roomId, blockedUserId) });
    },
    [navigation, router],
  );
}
