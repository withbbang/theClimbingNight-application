import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { AdminScreen } from '@/components/admin/AdminScreen';
import { AppText } from '@/components/ui/AppText';
import { Button } from '@/components/ui/Button';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { FadeInItem } from '@/components/ui/FadeInItem';
import { useAdminMutation } from '@/hooks/use-admin-mutation';
import { useNow } from '@/hooks/use-now';
import { useTheme } from '@/hooks/use-theme';
import { config } from '@/lib/config';
import { errorMessage } from '@/lib/error-message';
import { webLoginApi } from '@/lib/web-login-api';

/** K7Q2MX4P -> K7Q2-MX4P */
function withDash(code: string) {
  return code.replace(/(.{4})(?=.)/g, '$1-');
}

/** 남은 초가 줄어드는 다음 시각. 이미 지났으면 없다. */
function nextSecond(expiresAt: number, now: number) {
  const left = Math.ceil((expiresAt - now) / 1000);
  return left > 0 ? [expiresAt - (left - 1) * 1000] : [];
}

export default function AdminWebLoginScreen() {
  const { colors, radius, space } = useTheme();
  const [expiresAt, setExpiresAt] = useState(0);
  // 기기 시계가 틀려도 되도록, 응답의 수명(expiresInSeconds)만큼 받은 시각부터 센다.
  const [ttlSeconds, setTtlSeconds] = useState(0);
  const issue = useAdminMutation(() => webLoginApi.create(), [], {
    success: (data) => {
      // 필드가 빠진 응답이어도 NaN으로 깨지지 않게 코드 수명(60초)으로 센다.
      const ttl = data.expiresInSeconds ?? 60;
      setTtlSeconds(ttl);
      setExpiresAt(Date.now() + ttl * 1000);
    },
  });
  const requested = useRef(false);
  const now = useNow((time) => nextSecond(expiresAt, time));
  // now가 응답 전 시각에 머물러 있는 한 프레임에도 유효 시간을 넘겨 보이지 않게 한다.
  const secondsLeft = Math.min(
    ttlSeconds,
    Math.max(0, Math.ceil((expiresAt - now) / 1000)),
  );
  const live = issue.data !== undefined && secondsLeft > 0;

  useEffect(() => {
    if (!requested.current) {
      requested.current = true;
      void issue.submit();
    }
  }, [issue]);

  return (
    <AdminScreen title="웹 로그인" scroll>
      <View style={{ gap: space(5) }}>
        <FadeInItem index={1}>
          <AppText tone="muted">PC에서 관리자 웹 주소를 열고 이 코드를 넣으세요.</AppText>
          <AppText selectable variant="label">{`${config.webUrl}/admin`}</AppText>
        </FadeInItem>
        {issue.error ? <ErrorBanner message={errorMessage(issue.error)} /> : null}
        {live && issue.data ? (
          <FadeInItem
            index={2}
            style={{
              alignItems: 'center',
              gap: space(2),
              paddingVertical: space(6),
              borderRadius: radius.card,
              backgroundColor: colors.surface,
            }}
          >
            <AppText
              selectable
              accessibilityLabel={issue.data.code.split('').join(' ')}
              style={{
                fontFamily: 'Pretendard-ExtraBold',
                fontSize: 40,
                lineHeight: 48,
                letterSpacing: 2,
                fontVariant: ['tabular-nums'],
              }}
            >
              {withDash(issue.data.code)}
            </AppText>
            <AppText tone="muted" accessibilityLiveRegion="polite">
              {`${secondsLeft}초 남았어요`}
            </AppText>
          </FadeInItem>
        ) : issue.data ? (
          <FadeInItem index={2}>
            <AppText variant="title">시간이 지났어요</AppText>
          </FadeInItem>
        ) : null}
        {issue.data || issue.error || issue.isPending ? (
          <Button
            label="새 코드 받기"
            variant={live ? 'secondary' : 'primary'}
            loading={issue.isPending}
            onPress={() => void issue.submit()}
          />
        ) : null}
      </View>
    </AdminScreen>
  );
}
