import { useEffect, useRef } from 'react';
import { Keyboard, Platform } from 'react-native';

/** iOS에서 화면이 줄어드는 애니메이션은 키보드 이벤트를 JS가 받은 뒤에야 시작한다. 그만큼 더 기다린다. */
export const KEYBOARD_SETTLE_MARGIN_MS = 120;

/** Android는 키보드가 다 올라온 뒤에도 화면이 줄어드는 레이아웃이 다음 프레임에야 끝난다. 한 프레임 남짓 기다린다. */
export const ANDROID_SETTLE_MS = 50;

/**
 * 키보드가 올라오면 화면 높이가 다 줄어든 뒤에 `run`을 부른다.
 *
 * iOS의 KeyboardAvoidingView는 키보드와 같은 길이의 LayoutAnimation으로 화면을 줄인다.
 * 줄어드는 도중에 스크롤하면 그때의 높이에서 멈춰 끝까지 내려가지 않는다.
 * Android는 키보드가 다 올라온 뒤(keyboardDidShow) 애니메이션 없이 줄어, 레이아웃이 끝날 짧은 시간만 기다린다.
 *
 * `when`은 키보드 이벤트를 받은 순간에 묻는다(줄어든 뒤에는 스크롤 위치 판단이 달라질 수 있음).
 */
export function useAfterKeyboardShow(when: () => boolean, run: () => void) {
  const latest = useRef({ when, run });
  useEffect(() => {
    latest.current = { when, run };
  });

  useEffect(() => {
    const ios = Platform.OS === 'ios';
    let timer: ReturnType<typeof setTimeout> | undefined;
    const subscription = Keyboard.addListener(
      ios ? 'keyboardWillShow' : 'keyboardDidShow',
      (event) => {
        // 조건이 아니면 앞서 예약한 것도 그대로 둔다. 줄어드는 도중 다시 오는 이벤트(QuickType 막대 등)에서는
        // 스크롤 위치가 바뀌어 조건이 거짓일 수 있는데, 첫 이벤트가 잡은 스크롤을 지우면 끝까지 내려가지 않는다.
        if (!latest.current.when()) {
          return;
        }
        clearTimeout(timer);
        const wait = ios ? (event?.duration ?? 0) + KEYBOARD_SETTLE_MARGIN_MS : ANDROID_SETTLE_MS;
        timer = setTimeout(() => latest.current.run(), wait);
      },
    );
    return () => {
      subscription.remove();
      clearTimeout(timer);
    };
  }, []);
}
