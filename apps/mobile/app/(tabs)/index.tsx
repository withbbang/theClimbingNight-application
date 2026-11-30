import { ScrollView, View } from 'react-native';

import { useRouter } from 'expo-router';

import { useQueryClient } from '@tanstack/react-query';

import { HomeHeader } from '@/components/home/HomeHeader';
import { JoinBanner } from '@/components/home/JoinBanner';
import { NextMeetups } from '@/components/home/NextMeetups';
import { RecentNotices } from '@/components/home/RecentNotices';
import { Button } from '@/components/ui/Button';
import { PullToRefresh } from '@/components/ui/PullToRefresh';
import { Screen } from '@/components/ui/Screen';
import { useIsMember } from '@/hooks/use-role';
import { useTheme } from '@/hooks/use-theme';

const REFRESH_KEYS = [['meetups'], ['notices'], ['app-settings']];

export default function HomeScreen() {
  const { space } = useTheme();
  const router = useRouter();
  const client = useQueryClient();
  const isMember = useIsMember();

  return (
    <Screen bottomInset={false}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        // 스크롤 뷰는 자기 테두리 밖을 잘라 낸다. 머리의 메시지 배지가 버튼 위·오른쪽으로 삐져나오므로
        // 잘리는 테두리만 화면 여백 쪽으로 넓히고, 내용 자리는 같은 만큼의 안쪽 여백으로 그대로 둔다.
        style={{ marginHorizontal: -space(6), marginTop: -space(2) }}
        contentContainerStyle={{
          gap: space(8),
          paddingBottom: space(6),
          paddingHorizontal: space(6),
          paddingTop: space(2),
        }}
        refreshControl={
          <PullToRefresh
            onRefresh={() =>
              Promise.all(REFRESH_KEYS.map((queryKey) => client.invalidateQueries({ queryKey })))
            }
          />
        }
      >
        <HomeHeader />
        {isMember ? (
          <NextMeetups />
        ) : (
          <View style={{ gap: space(3) }}>
            <JoinBanner />
            <Button label="동호회 소개" variant="secondary" onPress={() => router.push('/about')} />
          </View>
        )}
        <RecentNotices />
      </ScrollView>
    </Screen>
  );
}
