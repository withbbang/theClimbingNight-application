import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionConfig } from 'motion/react';

import { ToastProvider } from '@/components/admin/Toast';
import { ReportList } from '@/components/admin/reports/ReportList';
import { ADMIN_REPORTS_KEY, REPORTS_REFETCH_MS } from '@/hooks/use-admin-reports';
import { fail, mockServer, ok, type Reply } from '@/test-utils/server';
import type { DmAdminMessageResponse } from '@/types/api/dm';
import type { ReportTargetResponse } from '@/types/api/moderation';
import type { PostResponse } from '@/types/api/post';

const LIST = '/report-targets?page=0&size=20';

const post = (over: Partial<PostResponse> = {}): PostResponse => ({
  id: 12,
  author: { id: 3, nickname: '달이', profileImageUrl: null },
  body: '신고된 게시물 본문',
  media: [
    {
      id: 1,
      type: 'IMAGE',
      url: 'https://r2.test/p/1.jpg',
      thumbnailUrl: 'https://r2.test/p/1-t.jpg',
      posterUrl: null,
      width: 100,
      height: 100,
      durationMs: null,
    },
  ],
  likeCount: 0,
  commentCount: 0,
  likedByMe: false,
  publishedAt: '2026-12-01T10:00:00+09:00',
  status: 'VISIBLE',
  mine: false,
  ...over,
});

const target = (over: Partial<ReportTargetResponse> = {}): ReportTargetResponse => ({
  targetType: 'POST',
  targetId: 12,
  targetStatus: 'VISIBLE',
  reportCount: 3,
  reasons: { SPAM: 2, OTHER: 1 },
  details: ['같은 글을 계속 올려요'],
  lastReportedAt: '2026-12-01T19:30:00+09:00',
  post: post(),
  quarantineUrls: [],
  comment: null,
  userNickname: null,
  userProfileImageUrl: null,
  userBio: null,
  dmMessage: null,
  cleanupFailed: false,
  ...over,
});

const pageOf = (items: ReportTargetResponse[], page = 0, totalPages = 1): Reply =>
  ok({ items, page, size: 20, totalElements: items.length, totalPages });

const ACT_POST = 'POST /report-targets/POST/12/actions';

function renderList() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MotionConfig skipAnimations>
          <ReportList />
        </MotionConfig>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { client, ...view };
}

const dmMsg = (id: number, nickname: string, body: string, over = {}): DmAdminMessageResponse => ({
  id,
  type: 'TEXT',
  sender: { id: id + 100, nickname, avatarUrl: null },
  body,
  system: null,
  status: 'VISIBLE',
  deleted: false,
  createdAt: '2026-12-01T10:00:00+09:00',
  image: null,
  ...over,
});

it('shows a post card with badge, status, count, reasons, details, time and photo', async () => {
  mockServer({ [LIST]: pageOf([target({ details: ['a', 'b', 'c', 'd', 'e'] })]) });

  renderList();

  const card = await screen.findByRole('listitem', { name: '달이의 게시물' });
  const view = within(card);
  expect(view.getByText('게시물')).toBeInTheDocument();
  expect(view.getByText('공개 중')).toBeInTheDocument();
  expect(view.getByRole('heading', { name: '신고 3건' })).toBeInTheDocument();
  expect(view.getByText('스팸·광고 2, 기타 1')).toBeInTheDocument();
  expect(view.getByText('12월 1일(화) 19:30')).toBeInTheDocument();
  expect(view.getByText('신고된 게시물 본문')).toBeInTheDocument();
  expect(view.getByText('a')).toBeInTheDocument();
  expect(view.getByText('c')).toBeInTheDocument();
  expect(view.queryByText('d')).toBeNull();
  expect(view.getByText('외 2건')).toBeInTheDocument();
  const photo = view.getByRole('img', { name: '달이의 게시물 사진 1' });
  expect(photo).toHaveAttribute('src', 'https://r2.test/p/1-t.jpg');
  expect(photo).toHaveAttribute('loading', 'lazy');
  expect(view.queryByText(/사진 정리에 실패했어요/)).toBeNull();
});

it('shows quarantine photos for a hidden post and warns when cleanup failed', async () => {
  mockServer({
    [LIST]: pageOf([
      target({
        targetStatus: 'HIDDEN_PENDING',
        cleanupFailed: true,
        quarantineUrls: ['https://q.test/1', 'https://q.test/2'],
        post: post({ media: [] }),
      }),
    ]),
  });

  renderList();

  expect(await screen.findByText('자동으로 숨김')).toBeInTheDocument();
  expect(
    screen.getByText('사진 정리에 실패했어요. 공개 사본이 남아 있을 수 있어요.'),
  ).toBeInTheDocument();
  expect(screen.getAllByRole('img').map((img) => img.getAttribute('src'))).toEqual([
    'https://q.test/1',
    'https://q.test/2',
  ]);
  expect(screen.getByRole('listitem', { name: '달이의 게시물' })).toHaveClass('border-danger');
  // 격리본 presigned 주소는 5분 뒤 만료되니 늦게 받지 않는다.
  for (const img of screen.getAllByRole('img')) {
    expect(img).toHaveAttribute('loading', 'eager');
  }
});

it('refetches the list every 4 minutes so photo urls stay fresh', async () => {
  mockServer({ [LIST]: pageOf([target()]) });

  const { client } = renderList();
  await screen.findByRole('listitem', { name: '달이의 게시물' });

  const query = client.getQueryCache().find({ queryKey: [...ADMIN_REPORTS_KEY, 0] });
  expect(query?.observers[0].options.refetchInterval).toBe(REPORTS_REFETCH_MS);
  expect(REPORTS_REFETCH_MS).toBeLessThan(5 * 60 * 1000);
});

it('loads a DM photo eagerly because its url expires', async () => {
  mockServer({
    [LIST]: pageOf([
      target({
        targetType: 'DM_MESSAGE',
        targetId: 77,
        post: null,
        dmMessage: {
          roomId: 4,
          roomType: 'DIRECT',
          message: dmMsg(77, '달이', '', {
            type: 'IMAGE',
            image: {
              mediaId: 1,
              width: 10,
              height: 10,
              largeUrl: 'https://d.test/l',
              smallUrl: 'https://d.test/s',
              urlExpiresAt: '2026-12-01T10:05:00+09:00',
            },
          }),
          before: [],
          after: [],
        },
      }),
    ]),
  });

  renderList();

  expect(await screen.findByRole('img', { name: '달이가 보낸 사진' })).toHaveAttribute(
    'loading',
    'eager',
  );
});

it('shows a comment with its author and body', async () => {
  mockServer({
    [LIST]: pageOf([
      target({
        targetType: 'COMMENT',
        targetId: 9,
        comment: {
          id: 9,
          postId: 12,
          author: { id: 4, nickname: '별이', profileImageUrl: null },
          body: '신고된 댓글 내용',
        },
      }),
    ]),
  });

  renderList();

  expect(await screen.findByText('댓글')).toBeInTheDocument();
  expect(screen.getByText('신고된 댓글 내용')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '별이의 댓글 숨기기' })).toBeInTheDocument();
  expect(screen.getAllByRole('img')).toHaveLength(1);
});

it('shows a user with photo, nickname and bio', async () => {
  mockServer({
    [LIST]: pageOf([
      target({
        targetType: 'USER',
        targetId: 7,
        targetStatus: 'ACTIVE',
        post: null,
        userNickname: '달이',
        userProfileImageUrl: 'https://r2.test/u.jpg',
        userBio: '벽 타는 밤이 좋아요',
      }),
    ]),
  });

  renderList();

  expect(await screen.findByText('사용자')).toBeInTheDocument();
  expect(screen.getByText('활동 중')).toBeInTheDocument();
  expect(screen.getByText('벽 타는 밤이 좋아요')).toBeInTheDocument();
  expect(screen.getByRole('img', { name: '달이 프로필 사진' })).toHaveAttribute(
    'src',
    'https://r2.test/u.jpg',
  );
  expect(screen.getByRole('button', { name: '달이 사용자 둘 다 내리기' })).toBeInTheDocument();
});

it('shows a DM with context and the reported message emphasized', async () => {
  mockServer({
    [LIST]: pageOf([
      target({
        targetType: 'DM_MESSAGE',
        targetId: 77,
        post: null,
        dmMessage: {
          roomId: 4,
          roomType: 'GROUP',
          message: dmMsg(77, '달이', '신고된 메시지 내용'),
          before: [dmMsg(75, '별이', '앞 대화예요')],
          after: [dmMsg(79, '해님', '뒤 대화예요', { status: 'HIDDEN', body: '가려진 본문' })],
        },
      }),
    ]),
  });

  renderList();

  expect(await screen.findByText('DM')).toBeInTheDocument();
  expect(screen.getByText('단체방')).toBeInTheDocument();
  expect(screen.getByText('앞 대화예요')).toBeInTheDocument();
  expect(screen.getByText('운영진이 가린 메시지예요')).toBeInTheDocument();
  expect(screen.getByText('가려진 본문')).toBeInTheDocument();
  const reported = screen.getByText('신고된 메시지 내용').closest('li');
  expect(reported).toHaveAttribute('aria-current', 'true');
  expect(screen.getByText('앞 대화예요').closest('li')).not.toHaveAttribute('aria-current');
});

it('shows the empty state', async () => {
  mockServer({ [LIST]: pageOf([]) });

  renderList();

  expect(await screen.findByText('처리할 신고가 없어요')).toBeInTheDocument();
});

it('confirms before acting, sends the action, refetches and focuses the heading', async () => {
  let done = false;
  const server = mockServer({
    [LIST]: () => (done ? pageOf([]) : pageOf([target()])),
    [ACT_POST]: () => {
      done = true;
      return { status: 204 };
    },
    '/report-targets?page=0&size=1': ok({
      items: [],
      page: 0,
      size: 1,
      totalElements: 0,
      totalPages: 0,
    }),
  });
  const user = userEvent.setup();
  renderList();

  await user.click(await screen.findByRole('button', { name: '달이의 게시물 숨기기' }));

  const dialog = await screen.findByRole('dialog', { name: '달이의 게시물 숨기기' });
  expect(
    within(dialog).getByText(
      '게시물 신고 3건을 처리해요. 피드에서 내리고 사진을 격리해요. 신고는 모두 처리돼요.',
    ),
  ).toBeInTheDocument();
  expect(server.calls.some((c) => c.method === 'POST')).toBe(false);

  await user.click(within(dialog).getByRole('button', { name: '숨기기 확정' }));

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(server.calls.find((c) => c.method === 'POST')?.body).toEqual({ action: 'HIDE' });
  expect(await screen.findByText('처리할 신고가 없어요')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: '신고', level: 1 })).toHaveFocus();
});

it('does nothing when the confirmation is cancelled', async () => {
  const server = mockServer({ [LIST]: pageOf([target()]), [ACT_POST]: { status: 204 } });
  const user = userEvent.setup();
  renderList();

  await user.click(await screen.findByRole('button', { name: '달이의 게시물 기각' }));
  await user.click(await screen.findByRole('button', { name: '취소' }));

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(server.calls.some((c) => c.method === 'POST')).toBe(false);
});

it.each([
  [400, 'COMMON_VALIDATION_FAILED', '이미 처리된 신고예요.'],
  [409, 'REPORT_ALREADY_HANDLED', '다른 운영진이 먼저 처리했어요.'],
])(
  'shows the %i message and refetches so the handled card disappears',
  async (status, code, message) => {
    let handled = false;
    const server = mockServer({
      [LIST]: () => (handled ? pageOf([]) : pageOf([target()])),
      [ACT_POST]: () => {
        handled = true;
        return fail(status, code, message);
      },
    });
    const user = userEvent.setup();
    renderList();
    await user.click(await screen.findByRole('button', { name: '달이의 게시물 기각' }));

    await user.click(await screen.findByRole('button', { name: '기각 확정' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(await screen.findByText('처리할 신고가 없어요')).toBeInTheDocument();
    expect(server.paths.filter((p) => p === LIST).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('heading', { name: '신고', level: 1 })).toHaveFocus();
  },
);

it('disables only the acting card while its action is pending', async () => {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  const other = target({
    targetId: 13,
    post: post({ id: 13, author: { id: 5, nickname: '해님', profileImageUrl: null } }),
  });
  globalThis.fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === 'POST') {
      await gate;
      return new Response(null, { status: 204 });
    }
    const items = [target(), other];
    return new Response(
      JSON.stringify({
        success: true,
        data: { items, page: 0, size: 20, totalElements: 2, totalPages: 1 },
      }),
      { status: 200 },
    );
  }) as typeof fetch;
  const user = userEvent.setup();
  renderList();
  await user.click(await screen.findByRole('button', { name: '달이의 게시물 기각' }));
  await user.click(await screen.findByRole('button', { name: '기각 확정' }));

  await waitFor(() =>
    expect(screen.getByRole('button', { name: '달이의 게시물 숨기기' })).toHaveAttribute(
      'aria-disabled',
      'true',
    ),
  );
  expect(screen.getByRole('button', { name: '해님의 게시물 숨기기' })).toHaveAttribute(
    'aria-disabled',
    'false',
  );

  await act(async () => release());
});

it('goes back a page when the last page empties', async () => {
  let handled = false;
  const server = mockServer({
    [LIST]: pageOf([target({ targetId: 1, post: post({ id: 1 }) })], 0, 2),
    '/report-targets?page=1&size=20': () => (handled ? pageOf([], 1, 1) : pageOf([target()], 1, 2)),
  });
  const { client } = renderList();
  await userEvent.click(await screen.findByRole('button', { name: /다음/ }));
  await screen.findByRole('button', { name: '달이의 게시물 숨기기' });

  handled = true;
  await act(() => client.invalidateQueries({ queryKey: ['admin', 'reports'] }));

  await waitFor(() => expect(server.paths.at(-1)).toBe(LIST));
  expect(await screen.findByRole('button', { name: '달이의 게시물 숨기기' })).toBeInTheDocument();
});

it('keeps a dialog opened for another card when an earlier request settles', async () => {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  const other = target({
    targetId: 13,
    post: post({ id: 13, author: { id: 5, nickname: '해님', profileImageUrl: null } }),
  });
  globalThis.fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === 'POST') {
      await gate;
      return new Response(null, { status: 204 });
    }
    return new Response(
      JSON.stringify({
        success: true,
        data: { items: [target(), other], page: 0, size: 20, totalElements: 2, totalPages: 1 },
      }),
      { status: 200 },
    );
  }) as typeof fetch;
  const user = userEvent.setup();
  renderList();
  await user.click(await screen.findByRole('button', { name: '달이의 게시물 기각' }));
  await user.click(await screen.findByRole('button', { name: '기각 확정' }));
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  await user.click(screen.getByRole('button', { name: '해님의 게시물 숨기기' }));
  await screen.findByRole('dialog', { name: '해님의 게시물 숨기기' });
  await act(async () => release());

  await waitFor(() => expect(screen.queryByRole('button', { name: '숨기기 확정' })).not.toBeNull());
  expect(screen.getByRole('dialog', { name: '해님의 게시물 숨기기' })).toBeInTheDocument();
});
