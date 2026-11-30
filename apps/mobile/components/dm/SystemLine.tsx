import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { useTheme } from '@/hooks/use-theme';

interface SystemLineProps {
  text: string;
  /** 날짜 줄은 분필색, 입장·퇴장 같은 시스템 줄은 흐리게. */
  tone?: 'default' | 'muted';
}

/** 방 가운데에 바탕 없이 놓이는 한 줄. 날짜 줄과 시스템 메시지에 쓴다. */
export function SystemLine({ text, tone = 'muted' }: SystemLineProps) {
  const { space } = useTheme();
  return (
    <View style={[styles.line, { paddingVertical: space(3) }]}>
      <AppText variant="caption" tone={tone} style={styles.text}>
        {text}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  line: { alignItems: 'center' },
  text: { textAlign: 'center' },
});
