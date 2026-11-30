import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

/**
 * Android에서 키보드가 떠 있는지. iOS는 늘 false다(이 값으로 레이아웃을 바꾸지 않는다).
 *
 * Android의 KeyboardAvoidingView는 keyboardDidShow·keyboardDidHide 때 바뀌므로 같은 이벤트를 듣는다.
 */
export function useAndroidKeyboardShown() {
  const android = Platform.OS === 'android';
  const [shown, setShown] = useState(() => android && Keyboard.isVisible());

  useEffect(() => {
    if (!android) {
      return;
    }
    const subscriptions = [
      Keyboard.addListener('keyboardDidShow', () => setShown(true)),
      Keyboard.addListener('keyboardDidHide', () => setShown(false)),
    ];
    return () => {
      for (const subscription of subscriptions) {
        subscription.remove();
      }
    };
  }, [android]);

  return android && shown;
}
