import type {
  ReportReason,
  ReportTargetAction,
  ReportTargetResponse,
  ReportTargetType,
} from '@/types/api/moderation';

// 규칙과 문구의 출처: apps/mobile/components/admin/ReportTargetRow.tsx (actionsOf·STATUS_LABELS·BADGES·targetName·reasonSummary),
// apps/mobile/components/feed/ReportSheet.tsx (REASONS). 앱 쪽이 바뀌면 같이 고친다.

export const TARGET_TYPE_LABEL: Record<ReportTargetType, string> = {
  USER: '사용자',
  COMMENT: '댓글',
  POST: '게시물',
  DM_MESSAGE: 'DM',
};

export const TARGET_STATUS_LABEL: Record<string, string> = {
  DRAFT: '게시 전',
  PENDING: '사진 정리 중',
  FAILED: '처리 실패',
  VISIBLE: '공개 중',
  HIDDEN_PENDING: '자동으로 숨김',
  HIDDEN: '숨김',
  DELETED: '삭제됨',
  ACTIVE: '활동 중',
  WITHDRAWN: '탈퇴',
};

/** 사유 표시 순서도 이 순서다. */
export const REASON_LABEL: Record<ReportReason, string> = {
  SPAM: '스팸·광고',
  SEXUAL: '음란·선정',
  ABUSE: '욕설·혐오·괴롭힘',
  PORTRAIT_PRIVACY: '초상권·사생활 침해',
  OTHER: '기타',
};

const REASON_ORDER = Object.keys(REASON_LABEL) as ReportReason[];

const HIDDEN = ['HIDDEN', 'HIDDEN_PENDING'];

// 지운 글(DELETED) 말고도 서버가 숨김·복원을 404로 거절하는 상태. 기각만 할 수 있다.
const LOCKED = ['DRAFT', 'FAILED'];

export const SHOWN_DETAILS = 3;

export interface ReportActionSpec {
  action: ReportTargetAction;
  label: string;
  /** 확인 상자에 적는 결과 설명(앱 `ConfirmAction`의 message와 같다). */
  message: string;
  /** 숨기기·내리기·지우기처럼 내용을 가리는 조치. 확인 상자를 위험색으로 보인다. */
  danger: boolean;
}

/** "스팸·광고 2, 기타 1". 0건인 사유는 뺀다. */
export function reasonSummary(reasons: ReportTargetResponse['reasons']): string {
  return REASON_ORDER.filter((reason) => (reasons[reason] ?? 0) > 0)
    .map((reason) => `${REASON_LABEL[reason]} ${reasons[reason]}`)
    .join(', ');
}

/** 화면 낭독기와 버튼 이름에 쓰는 대상 이름. */
export function targetName(target: ReportTargetResponse): string {
  if (target.targetType === 'USER') {
    return `${target.userNickname ?? '탈퇴한 회원'} 사용자`;
  }
  if (target.targetType === 'COMMENT') {
    return target.comment
      ? `${target.comment.author.nickname}의 댓글`
      : `${target.targetId}번 댓글`;
  }
  if (target.targetType === 'DM_MESSAGE') {
    const sender = target.dmMessage?.message.sender?.nickname;
    return target.dmMessage
      ? `${sender ?? '탈퇴한 사용자'}의 메시지`
      : `${target.targetId}번 메시지`;
  }
  return target.post ? `${target.post.author.nickname}의 게시물` : `${target.targetId}번 게시물`;
}

/** 대상 상태에서 고를 수 있는 조치. 서버가 거절하는 조치는 내놓지 않는다. */
export function reportActions(target: ReportTargetResponse): ReportActionSpec[] {
  const dismiss = (message: string): ReportActionSpec => ({
    action: 'DISMISS',
    label: '기각',
    message,
    danger: false,
  });
  const hide = (action: ReportTargetAction, label: string, message: string): ReportActionSpec => ({
    action,
    label,
    message,
    danger: true,
  });

  if (target.targetType === 'USER') {
    const photo = !!target.userProfileImageUrl;
    const bio = !!target.userBio;
    const actions: ReportActionSpec[] = [];
    if (photo) {
      actions.push(
        hide(
          'REMOVE_PROFILE_IMAGE',
          '프로필 사진 내리기',
          '프로필 사진을 내려요. 신고는 모두 처리돼요.',
        ),
      );
    }
    if (bio) {
      actions.push(
        hide('CLEAR_BIO', '자기소개 지우기', '자기소개를 지워요. 신고는 모두 처리돼요.'),
      );
    }
    if (photo && bio) {
      actions.push(
        hide(
          'REMOVE_PROFILE',
          '둘 다 내리기',
          '프로필 사진을 내리고 자기소개를 지워요. 신고는 모두 처리돼요.',
        ),
      );
    }
    actions.push(dismiss('신고를 모두 기각해요.'));
    return actions;
  }

  const comment = target.targetType === 'COMMENT';
  const dm = target.targetType === 'DM_MESSAGE';
  const noun = comment ? '댓글' : dm ? '메시지' : '글';
  if (target.targetStatus === 'DELETED') {
    return [dismiss(`이미 지워진 ${noun}이에요. 신고를 닫아요.`)];
  }
  if (!comment && !dm && LOCKED.includes(target.targetStatus)) {
    return [dismiss('숨기거나 복원할 수 없는 글이에요. 신고를 닫아요.')];
  }

  const autoHidden = target.targetStatus === 'HIDDEN_PENDING';
  const hidden = HIDDEN.includes(target.targetStatus);
  const actions: ReportActionSpec[] = [];
  if (target.targetStatus !== 'HIDDEN') {
    actions.push(
      hide(
        'HIDE',
        '숨기기',
        autoHidden
          ? `자동으로 숨긴 ${noun}을 그대로 숨겨 두고 신고를 처리해요.`
          : comment
            ? '댓글을 숨겨요. 신고는 모두 처리돼요.'
            : dm
              ? '메시지를 가려요. 신고는 모두 처리돼요.'
              : '피드에서 내리고 사진을 격리해요. 신고는 모두 처리돼요.',
      ),
    );
  }
  if (hidden) {
    actions.push({
      action: 'RESTORE',
      label: '복원',
      message:
        comment || dm
          ? '다시 보이게 해요. 신고는 모두 기각돼요.'
          : '다시 피드에 올려요. 신고는 모두 기각돼요.',
      danger: false,
    });
  }
  actions.push(
    dismiss(
      autoHidden
        ? `신고를 모두 기각하고 자동으로 숨긴 ${noun}을 다시 ${comment || dm ? '보이게' : '올려'}요.`
        : `신고를 모두 기각해요. ${noun}은 그대로 둬요.`,
    ),
  );
  return actions;
}
