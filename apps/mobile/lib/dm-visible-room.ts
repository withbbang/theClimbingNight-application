/**
 * 지금 사용자가 보고 있는 대화방 id. 방 화면이 포커스이고 앱이 앞에 있을 때만 그 방 id다.
 * 보고 있는 방의 새 메시지 푸시는 배너를 띄우지 않는 데 쓴다.
 */
let visible: number | null = null;

export function setVisibleDmRoom(id: number | null) {
  visible = id;
}

export function visibleDmRoom(): number | null {
  return visible;
}
