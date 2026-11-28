import { useState } from 'react';
import { View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { BackButton } from '@/components/ui/BackButton';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { FadeInItem } from '@/components/ui/FadeInItem';
import { Screen } from '@/components/ui/Screen';
import { Toggle } from '@/components/ui/Toggle';
import { useAutoplayPref } from '@/hooks/use-autoplay-pref';
import { useTheme } from '@/hooks/use-theme';

/** 이 기기에만 저장하는 영상 재생 설정. 로그인하지 않아도 바꿀 수 있다. */
export default function VideoSettingsScreen() {
  const { space } = useTheme();
  const { autoplayOnCellular, loaded, setAutoplayOnCellular } = useAutoplayPref();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const change = (next: boolean) => {
    setSaving(true);
    setFailed(false);
    // 저장에 실패하면 스토어가 이전 값으로 되돌린다.
    setAutoplayOnCellular(next)
      .catch(() => setFailed(true))
      .finally(() => setSaving(false));
  };

  return (
    <Screen scroll>
      <BackButton />
      <View style={{ gap: space(5) }}>
        <FadeInItem index={0}>
          <AppText variant="display" accessibilityRole="header">
            영상 재생
          </AppText>
        </FadeInItem>
        <View style={{ gap: space(2) }}>
          <FadeInItem index={1}>
            <Toggle
              label="셀룰러에서 영상 자동 재생"
              description="끄면 셀룰러 데이터로는 영상을 눌러야 재생해요."
              value={autoplayOnCellular}
              disabled={!loaded || saving}
              onChange={change}
            />
          </FadeInItem>
          <FadeInItem index={2} style={{ gap: space(1) }}>
            <AppText variant="caption" tone="muted">
              기기에서 동작 줄이기를 켜 두면 자동 재생하지 않아요.
            </AppText>
            <AppText variant="caption" tone="muted">
              이 설정은 이 기기에만 저장돼요.
            </AppText>
          </FadeInItem>
        </View>
        {failed ? <ErrorBanner message="설정을 저장하지 못했어요. 다시 시도해 주세요." /> : null}
      </View>
    </Screen>
  );
}
