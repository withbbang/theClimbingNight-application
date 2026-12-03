import {
  reasonSummary,
  reportActions,
  TARGET_STATUS_LABEL,
  TARGET_TYPE_LABEL,
  targetName,
} from '@/lib/report-actions';
import type { ReportTargetResponse } from '@/types/api/moderation';

const target = (over: Partial<ReportTargetResponse> = {}): ReportTargetResponse => ({
  targetType: 'POST',
  targetId: 5,
  targetStatus: 'VISIBLE',
  reportCount: 3,
  reasons: { SPAM: 2, OTHER: 1 },
  details: [],
  lastReportedAt: '2026-12-01T10:00:00+09:00',
  post: null,
  quarantineUrls: [],
  comment: null,
  userNickname: null,
  userProfileImageUrl: null,
  userBio: null,
  dmMessage: null,
  cleanupFailed: false,
  ...over,
});

const user = (over: Partial<ReportTargetResponse> = {}) =>
  target({ targetType: 'USER', targetStatus: 'ACTIVE', userNickname: '달이', ...over });

const actionsOf = (t: ReportTargetResponse) => reportActions(t).map((a) => a.action);

describe('reportActions for a USER', () => {
  it('offers only 기각 without photo or bio', () => {
    expect(actionsOf(user())).toEqual(['DISMISS']);
  });

  it('offers 자기소개 지우기 only when there is a bio', () => {
    expect(actionsOf(user({ userBio: '소개' }))).toEqual(['CLEAR_BIO', 'DISMISS']);
  });

  it('offers 프로필 사진 내리기 only when there is a photo', () => {
    expect(actionsOf(user({ userProfileImageUrl: 'https://r2.test/p.jpg' }))).toEqual([
      'REMOVE_PROFILE_IMAGE',
      'DISMISS',
    ]);
  });

  it('adds 둘 다 내리기 when there are both', () => {
    const actions = reportActions(
      user({ userProfileImageUrl: 'https://r2.test/p.jpg', userBio: '소개' }),
    );
    expect(actions.map((a) => [a.action, a.label, a.danger])).toEqual([
      ['REMOVE_PROFILE_IMAGE', '프로필 사진 내리기', true],
      ['CLEAR_BIO', '자기소개 지우기', true],
      ['REMOVE_PROFILE', '둘 다 내리기', true],
      ['DISMISS', '기각', false],
    ]);
  });
});

describe('reportActions for posts, comments and DMs', () => {
  it.each(['POST', 'COMMENT', 'DM_MESSAGE'] as const)(
    'offers 숨기기·기각 for a visible %s',
    (type) => {
      expect(actionsOf(target({ targetType: type }))).toEqual(['HIDE', 'DISMISS']);
    },
  );

  it.each(['POST', 'COMMENT', 'DM_MESSAGE'] as const)(
    'offers 복원·기각 for a hidden %s',
    (type) => {
      expect(actionsOf(target({ targetType: type, targetStatus: 'HIDDEN' }))).toEqual([
        'RESTORE',
        'DISMISS',
      ]);
    },
  );

  it('offers 숨기기·복원·기각 for an auto-hidden item', () => {
    expect(actionsOf(target({ targetStatus: 'HIDDEN_PENDING' }))).toEqual([
      'HIDE',
      'RESTORE',
      'DISMISS',
    ]);
  });

  it.each(['POST', 'COMMENT', 'DM_MESSAGE'] as const)(
    'offers only 기각 for a deleted %s',
    (type) => {
      expect(actionsOf(target({ targetType: type, targetStatus: 'DELETED' }))).toEqual(['DISMISS']);
    },
  );

  it.each(['DRAFT', 'FAILED'])('offers only 기각 for a %s post', (status) => {
    expect(actionsOf(target({ targetStatus: status }))).toEqual(['DISMISS']);
  });

  it('does not lock comments or DMs by post-only states', () => {
    expect(actionsOf(target({ targetType: 'COMMENT', targetStatus: 'FAILED' }))).toEqual([
      'HIDE',
      'DISMISS',
    ]);
  });

  it('marks 숨기기 as danger and 복원·기각 as not', () => {
    const hidden = reportActions(target({ targetStatus: 'HIDDEN_PENDING' }));
    expect(hidden.map((a) => a.danger)).toEqual([true, false, false]);
  });

  it('words the messages like the app', () => {
    expect(reportActions(target())[0].message).toBe(
      '피드에서 내리고 사진을 격리해요. 신고는 모두 처리돼요.',
    );
    expect(reportActions(target({ targetType: 'COMMENT' }))[0].message).toBe(
      '댓글을 숨겨요. 신고는 모두 처리돼요.',
    );
    expect(reportActions(target({ targetType: 'DM_MESSAGE' }))[0].message).toBe(
      '메시지를 가려요. 신고는 모두 처리돼요.',
    );
    expect(reportActions(target({ targetStatus: 'HIDDEN_PENDING' })).at(-1)?.message).toBe(
      '신고를 모두 기각하고 자동으로 숨긴 글을 다시 올려요.',
    );
    expect(reportActions(target({ targetStatus: 'DELETED' }))[0].message).toBe(
      '이미 지워진 글이에요. 신고를 닫아요.',
    );
  });
});

describe('labels', () => {
  it('names the target types and statuses', () => {
    expect(TARGET_TYPE_LABEL).toEqual({
      USER: '사용자',
      COMMENT: '댓글',
      POST: '게시물',
      DM_MESSAGE: 'DM',
    });
    expect(TARGET_STATUS_LABEL.HIDDEN_PENDING).toBe('자동으로 숨김');
    expect(TARGET_STATUS_LABEL.FAILED).toBe('처리 실패');
  });

  it('summarizes reasons in a fixed order and drops zero counts', () => {
    expect(reasonSummary({ OTHER: 1, SPAM: 2, ABUSE: 0 })).toBe('스팸·광고 2, 기타 1');
  });

  it('names targets, falling back when the content is gone', () => {
    expect(targetName(user())).toBe('달이 사용자');
    expect(targetName(user({ userNickname: null }))).toBe('탈퇴한 회원 사용자');
    expect(targetName(target({ targetType: 'COMMENT', targetId: 9 }))).toBe('9번 댓글');
    expect(targetName(target())).toBe('5번 게시물');
  });
});
