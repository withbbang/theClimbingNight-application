import { StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/ui/Avatar';
import type { DmRoomType } from '@/types/api/dm';

interface RoomAvatarMember {
  nickname: string | null;
  avatarUrl: string | null;
}

interface RoomAvatarProps {
  members: RoomAvatarMember[];
  type: DmRoomType;
  size: number;
}

const WITHDRAWN = '탈퇴한 사용자';

/** 1:1은 상대 아바타 하나, 단체는 최대 2명이 비스듬히 겹친다. */
export function RoomAvatar({ members, type, size }: RoomAvatarProps) {
  if (type === 'DIRECT' || members.length < 2) {
    const member = members[0];
    return (
      <Avatar nickname={member?.nickname ?? WITHDRAWN} imageUrl={member?.avatarUrl} size={size} />
    );
  }
  const small = Math.round(size * 0.68);
  return (
    <View style={{ width: size, height: size }}>
      {members.slice(0, 2).map((member, i) => (
        <View key={i} style={[styles.abs, i === 0 ? styles.first : styles.second]}>
          <Avatar
            nickname={member.nickname ?? WITHDRAWN}
            imageUrl={member.avatarUrl}
            size={small}
          />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  abs: { position: 'absolute' },
  first: { left: 0, top: 0 },
  second: { right: 0, bottom: 0 },
});
