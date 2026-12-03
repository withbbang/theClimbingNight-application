import { QueryClient } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { NoticeEditor } from '@/components/admin/notices/NoticeEditor';
import { renderAdmin } from '@/components/admin/roster/__tests__/fixtures';
import { fail, mockServer, ok } from '@/test-utils/server';
import type { NoticeResponse } from '@/types/api/notice';

const push = vi.fn();
const replace = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace }),
}));

beforeEach(() => {
  push.mockClear();
  replace.mockClear();
});

const notice = (over: Partial<NoticeResponse> = {}): NoticeResponse => ({
  id: 3,
  title: '암장 휴무',
  body: '본문입니다',
  pinned: true,
  publishedAt: '2026-12-01T19:30:00+09:00',
  updatedAt: '2026-12-01T19:30:00+09:00',
  ...over,
});

const created = { status: 201, body: { success: true, data: notice({ id: 31 }) } };

async function fillNew() {
  await userEvent.type(screen.getByLabelText('제목'), '새 공지');
  await userEvent.type(screen.getByLabelText('본문 (마크다운)'), '내용');
}

describe('new notice', () => {
  it('tells that members get a push, limits lengths and disables the button when empty', async () => {
    // when
    renderAdmin(<NoticeEditor />);

    // then
    expect(screen.getByText('올리면 회원에게 알림이 가요.')).toBeInTheDocument();
    expect(screen.getByLabelText('제목')).toHaveAttribute('maxlength', '100');
    expect(screen.getByLabelText('본문 (마크다운)')).toHaveAttribute('maxlength', '10000');
    expect(screen.getByLabelText('맨 위에 고정')).not.toBeChecked();
    expect(screen.getByRole('button', { name: '올리기' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText('제목'), '제목만');
    expect(screen.getByRole('button', { name: '올리기' })).toBeDisabled();
  });

  it('renders the markdown in the preview tab', async () => {
    // given
    renderAdmin(<NoticeEditor />);
    await userEvent.type(screen.getByLabelText('본문 (마크다운)'), '**굵게** 씁니다');

    // when
    await userEvent.click(screen.getByRole('button', { name: '미리보기' }));

    // then
    const strong = screen.getByText('굵게');
    expect(strong.tagName).toBe('STRONG');
    expect(screen.queryByLabelText('본문 (마크다운)')).not.toBeInTheDocument();

    // when: 작성으로 돌아오면 쓴 글이 그대로
    await userEvent.click(screen.getByRole('button', { name: '작성' }));
    expect(screen.getByLabelText('본문 (마크다운)')).toHaveValue('**굵게** 씁니다');
  });

  it('posts the notice and goes to it', async () => {
    // given
    const server = mockServer({ 'POST /notices': created });
    renderAdmin(<NoticeEditor />);
    await fillNew();
    await userEvent.click(screen.getByLabelText('맨 위에 고정'));

    // when
    await userEvent.click(screen.getByRole('button', { name: '올리기' }));

    // then
    await waitFor(() => expect(push).toHaveBeenCalledWith('/admin/notices/31'));
    const post = server.calls.find((c) => c.method === 'POST');
    expect(post?.path).toBe('/notices');
    expect(post?.body).toEqual({ title: '새 공지', body: '내용', pinned: true });
  });

  it('posts the body exactly as typed, without trimming', async () => {
    // given
    const server = mockServer({ 'POST /notices': created });
    renderAdmin(<NoticeEditor />);
    await userEvent.type(screen.getByLabelText('제목'), ' 새 공지 ');
    fireEvent.change(screen.getByLabelText('본문 (마크다운)'), {
      target: { value: '    코드\n' },
    });

    // when
    await userEvent.click(screen.getByRole('button', { name: '올리기' }));

    // then
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(server.calls.find((c) => c.method === 'POST')?.body).toEqual({
      title: '새 공지',
      body: '    코드\n',
      pinned: false,
    });
  });

  it('keeps the button disabled for a whitespace-only body', async () => {
    // given
    renderAdmin(<NoticeEditor />);
    await userEvent.type(screen.getByLabelText('제목'), '제목');

    // when
    fireEvent.change(screen.getByLabelText('본문 (마크다운)'), { target: { value: '  \n ' } });

    // then
    expect(screen.getByRole('button', { name: '올리기' })).toBeDisabled();
  });

  it('does not post twice when pressed again before navigating', async () => {
    // given
    const server = mockServer({ 'POST /notices': created });
    renderAdmin(<NoticeEditor />);
    await fillNew();
    const button = screen.getByRole('button', { name: '올리기' });
    await userEvent.click(button);
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));

    // when: 이동이 끝나기 전 다시 누른다
    await userEvent.click(button);

    // then
    expect(server.calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });

  it('warns it may already be posted when the response never came', async () => {
    // given: 없는 경로는 네트워크 오류
    mockServer({});
    renderAdmin(<NoticeEditor />);
    await fillNew();

    // when
    await userEvent.click(screen.getByRole('button', { name: '올리기' }));

    // then
    expect(await screen.findByText(/이미 올라갔을 수 있어요/)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it('warns the same on timeout', async () => {
    // given
    globalThis.fetch = vi.fn(async () => {
      throw new DOMException('timeout', 'TimeoutError');
    });
    renderAdmin(<NoticeEditor />);
    await fillNew();

    // when
    await userEvent.click(screen.getByRole('button', { name: '올리기' }));

    // then
    expect(await screen.findByText(/이미 올라갔을 수 있어요/)).toBeInTheDocument();
  });
});

describe('edit notice', () => {
  it('fills the values and says edits send no push', async () => {
    // given
    mockServer({ '/notices/3': ok(notice()) });

    // when
    renderAdmin(<NoticeEditor noticeId={3} />);

    // then
    expect(await screen.findByLabelText('제목')).toHaveValue('암장 휴무');
    expect(screen.getByLabelText('본문 (마크다운)')).toHaveValue('본문입니다');
    expect(screen.getByLabelText('맨 위에 고정')).toBeChecked();
    expect(screen.getByText('고쳐도 알림은 다시 가지 않아요.')).toBeInTheDocument();
  });

  it('saves with PUT', async () => {
    // given
    const server = mockServer({
      '/notices/3': ok(notice()),
      'PUT /notices/3': ok(notice({ title: '바뀜' })),
    });
    renderAdmin(<NoticeEditor noticeId={3} />);
    const title = await screen.findByLabelText('제목');
    await userEvent.clear(title);
    await userEvent.type(title, '바뀜');

    // when
    await userEvent.click(screen.getByRole('button', { name: '저장' }));

    // then
    expect(await screen.findByText('공지를 저장했어요')).toBeInTheDocument();
    const put = server.calls.find((c) => c.method === 'PUT');
    expect(put?.path).toBe('/notices/3');
    expect(put?.body).toEqual({ title: '바뀜', body: '본문입니다', pinned: true });
  });

  it('confirms before deleting, then goes back to the list', async () => {
    // given
    const server = mockServer({
      '/notices/3': ok(notice()),
      'DELETE /notices/3': { status: 204 },
    });
    renderAdmin(<NoticeEditor noticeId={3} />);
    await screen.findByLabelText('제목');

    // when
    await userEvent.click(screen.getByRole('button', { name: '삭제' }));

    // then
    expect(screen.getByText('암장 휴무 — 지운 공지는 되돌릴 수 없어요.')).toBeInTheDocument();
    expect(server.calls.some((c) => c.method === 'DELETE')).toBe(false);

    // when
    await userEvent.click(screen.getByRole('button', { name: '공지 삭제 확정' }));

    // then
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/admin/notices'));
    expect(server.calls.find((c) => c.method === 'DELETE')?.path).toBe('/notices/3');
  });

  it('keeps delete unavailable while saving', async () => {
    // given: 저장이 끝나지 않는다
    let release: () => void = () => undefined;
    const base = mockServer({ '/notices/3': ok(notice()) });
    const inner = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        await new Promise<void>((resolve) => (release = resolve));
        return new Response(JSON.stringify(ok(notice()).body), { status: 200 });
      }
      return inner(input, init);
    });
    renderAdmin(<NoticeEditor noticeId={3} />);
    await screen.findByLabelText('제목');

    // when
    await userEvent.click(screen.getByRole('button', { name: '저장' }));

    // then
    const remove = screen.getByRole('button', { name: '삭제' });
    expect(remove).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(remove);
    expect(screen.queryByText('공지를 지울까요?')).not.toBeInTheDocument();
    expect(base.calls.some((c) => c.method === 'DELETE')).toBe(false);
    release();
  });

  it('shows not-found with a link back for a 404', async () => {
    // given
    mockServer({ '/notices/9': fail(404, 'COMMON_NOT_FOUND', '찾을 수 없습니다.') });

    // when
    renderAdmin(<NoticeEditor noticeId={9} />);

    // then
    expect(await screen.findByText('공지를 찾을 수 없어요')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '공지 목록으로' })).toHaveAttribute(
      'href',
      '/admin/notices',
    );
  });

  it('shows not-found for an invalid id', () => {
    // when
    renderAdmin(<NoticeEditor noticeId={null} />);

    // then
    expect(screen.getByText('공지를 찾을 수 없어요')).toBeInTheDocument();
  });
});

it('does not refetch the deleted notice or flash not-found, and drops its cache after leaving', async () => {
  // given
  const remove = vi.spyOn(QueryClient.prototype, 'removeQueries');
  const server = mockServer({ '/notices/3': ok(notice()), 'DELETE /notices/3': { status: 204 } });
  const view = renderAdmin(<NoticeEditor noticeId={3} />);
  await screen.findByLabelText('제목');

  // when
  await userEvent.click(screen.getByRole('button', { name: '삭제' }));
  await userEvent.click(screen.getByRole('button', { name: '공지 삭제 확정' }));

  // then: 이동하는 동안 상세를 다시 받거나 지우지 않는다
  await waitFor(() => expect(replace).toHaveBeenCalledWith('/admin/notices'));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(server.calls.filter((c) => c.method === 'GET' && c.path === '/notices/3')).toHaveLength(1);
  expect(screen.queryByText('공지를 찾을 수 없어요')).not.toBeInTheDocument();
  expect(screen.getByLabelText('제목')).toBeInTheDocument();
  expect(remove).not.toHaveBeenCalled();

  // when: 화면이 사라진다
  view.unmount();

  // then
  expect(remove).toHaveBeenCalledWith({ queryKey: ['admin', 'notices', 3] });
  remove.mockRestore();
});
