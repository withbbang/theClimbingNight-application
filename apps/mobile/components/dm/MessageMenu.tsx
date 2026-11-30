import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useQueryClient } from '@tanstack/react-query';
import { FlagIcon } from 'phosphor-react-native/src/icons/Flag';

import { MenuItem } from '@/components/dm/MessageBubble';
import { ReportSheet } from '@/components/feed/ReportSheet';
import { Button } from '@/components/ui/Button';
import { ConfirmAction, ConfirmPanel } from '@/components/ui/ConfirmAction';
import { forgetDmRoom } from '@/hooks/use-dm';
import { useLeaveRoomScreens } from '@/hooks/use-leave-room-screens';
import { useBlocks, useBlockUser } from '@/hooks/use-moderation';
import { refreshLatestMessages, useDeleteDmMessage } from '@/hooks/use-room-messages';
import { useTheme } from '@/hooks/use-theme';
import { errorMessage } from '@/lib/error-message';
import type { LocalMessage } from '@/lib/dm-messages';
import type { DmRoomResponse } from '@/types/api/dm';

interface MessageMenuProps {
  message: LocalMessage;
  room: DmRoomResponse;
  myId: number;
  onClose: () => void;
}

/** 메뉴를 열 수 있는 메시지인지. 보내는 중·실패·시스템·삭제·가려진 메시지는 아니다. */
export function hasMessageMenu(message: LocalMessage) {
  return (
    !message.local && message.id > 0 && message.type !== 'SYSTEM' && message.status === 'VISIBLE'
  );
}

/** 말풍선 아래에 펼쳐지는 메뉴. 내 것은 삭제, 남의 것은 신고(1:1은 차단도). */
export function MessageMenu({ message, room, myId, onClose }: MessageMenuProps) {
  const client = useQueryClient();
  const leaveScreens = useLeaveRoomScreens();
  const { colors, space } = useTheme();
  const remove = useDeleteDmMessage(room.id);
  const block = useBlockUser();
  const [step, setStep] = useState<'menu' | 'report' | 'block'>('menu');
  const sender = message.sender;
  const mine = sender?.id === myId;
  const nickname = sender?.nickname ?? null;
  const direct = room.type === 'DIRECT';
  const blocks = useBlocks();
  // 이미 차단한 사람이면(단체방에서 펼친 메시지) 다시 차단을 묻지 않는다.
  const canBlock =
    !!sender && !!nickname && !(blocks.data ?? []).some((item) => item.userId === sender.id);

  async function blockSender() {
    if (!sender) {
      return false;
    }
    const done = (await block.submit(sender.id)) === true;
    if (done) {
      // 차단하면 서버가 대화 목록에서 1:1 방을 뺀다. 무효화는 useBlockUser가 한다.
      // 1:1이면 방 캐시와 방·그 사람 프로필 화면을 걷어 내고 목록으로 간다.
      if (direct) {
        forgetDmRoom(client, room.id);
        leaveScreens(room.id, sender.id);
      } else {
        onClose();
      }
    }
    return done;
  }

  if (step === 'report') {
    return (
      <ReportSheet
        targetType="DM_MESSAGE"
        targetId={message.id}
        onClose={onClose}
        // 신고가 쌓여 바로 가려졌을 수 있다. 03에서 상태 이벤트로 바뀌는 임시 처리.
        onSent={() => void refreshLatestMessages(client, room.id)}
        onReceived={canBlock ? () => setStep('block') : undefined}
      />
    );
  }
  if (step === 'block') {
    return (
      <ConfirmPanel
        message={`${nickname}님을 차단할까요?`}
        confirmLabel="차단 확정"
        loading={block.isPending}
        error={block.error ? errorMessage(block.error) : null}
        onConfirm={blockSender}
        onBack={onClose}
      />
    );
  }

  return (
    <View
      accessibilityLabel="메시지 메뉴"
      style={[styles.menu, { gap: space(2), marginTop: space(2) }]}
    >
      {mine ? (
        <MenuItem index={0}>
          <ConfirmAction
            label="삭제"
            confirmLabel="삭제 확정"
            message="모두에게 삭제된 메시지로 보여요"
            loading={remove.isPending}
            error={remove.error ? errorMessage(remove.error) : null}
            onConfirm={async () => {
              const done = (await remove.submit(message.id)) === true;
              if (done) {
                onClose();
              }
              return done;
            }}
          />
        </MenuItem>
      ) : (
        <>
          <MenuItem index={0}>
            <Button
              label="신고"
              variant="secondary"
              icon={<FlagIcon size={18} color={colors.text} weight="bold" />}
              onPress={() => setStep('report')}
            />
          </MenuItem>
          {direct && canBlock ? (
            <MenuItem index={1}>
              <ConfirmAction
                label={`${nickname}님 차단`}
                confirmLabel="차단 확정"
                message={`${nickname}님을 차단할까요? 대화 목록에서도 사라져요.`}
                loading={block.isPending}
                error={block.error ? errorMessage(block.error) : null}
                onConfirm={blockSender}
              />
            </MenuItem>
          ) : null}
        </>
      )}
      <MenuItem index={2}>
        <Button label="닫기" variant="text" onPress={onClose} />
      </MenuItem>
    </View>
  );
}

const styles = StyleSheet.create({
  menu: { alignSelf: 'stretch' },
});
