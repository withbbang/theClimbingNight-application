import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { InquiryDetail } from '@/components/admin/inquiries/InquiryDetail';
import { renderAdmin } from '@/components/admin/roster/__tests__/fixtures';
import { fail, mockServer, ok } from '@/test-utils/server';
import type { InquiryAdminResponse } from '@/types/api/inquiry';

const inquiry = (over: Partial<InquiryAdminResponse> = {}): InquiryAdminResponse => ({
  id: 9,
  title: '결제가 안 돼요',
  body: '굿즈 결제가 실패해요',
  status: 'OPEN',
  answer: null,
  answeredAt: null,
  createdAt: '2026-12-01T19:30:00+09:00',
  userId: 7,
  nickname: '클라이머',
  ...over,
});

const answered = (answer: string) =>
  inquiry({ status: 'ANSWERED', answer, answeredAt: '2026-12-02T10:00:00+09:00' });

it('shows the inquiry and the first-answer guide with the send button disabled when empty', async () => {
  mockServer({ '/inquiries/9': ok(inquiry()) });

  renderAdmin(<InquiryDetail inquiryId={9} />);

  expect(await screen.findByText('결제가 안 돼요')).toBeInTheDocument();
  expect(screen.getByText('굿즈 결제가 실패해요')).toBeInTheDocument();
  expect(screen.getByText('클라이머, 12월 1일(화) 19:30')).toBeInTheDocument();
  expect(screen.getByText('보내면 문의한 사람에게 알림이 가요.')).toBeInTheDocument();
  expect(screen.getByLabelText('답변')).toHaveAttribute('maxlength', '2000');
  expect(screen.getByRole('button', { name: '답변 보내기' })).toBeDisabled();
});

it('sends the trimmed answer, toasts, invalidates lists and switches to edit mode', async () => {
  // given
  let saved = false;
  const server = mockServer({
    '/inquiries/9': () => ok(saved ? answered('확인해 볼게요') : inquiry()),
    'PUT /inquiries/9/answer': () => {
      saved = true;
      return ok(answered('확인해 볼게요'));
    },
  });
  renderAdmin(<InquiryDetail inquiryId={9} />);
  await userEvent.type(await screen.findByLabelText('답변'), '  확인해 볼게요  ');

  // when
  await userEvent.click(screen.getByRole('button', { name: '답변 보내기' }));

  // then
  expect(await screen.findByText('답변을 보냈어요')).toBeInTheDocument();
  const put = server.calls.find((c) => c.method === 'PUT');
  expect(put?.path).toBe('/inquiries/9/answer');
  expect(put?.body).toEqual({ answer: '확인해 볼게요' });
  expect(await screen.findByRole('button', { name: '답변 고치기' })).toBeInTheDocument();
  expect(screen.getByText('답변을 고쳐도 알림은 다시 가지 않아요.')).toBeInTheDocument();
  expect(screen.getByLabelText('답변')).toHaveValue('확인해 볼게요');
  // 처음 한 번과 답변 뒤 한 번뿐이다.
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(server.calls.filter((c) => c.method === 'GET' && c.path === '/inquiries/9')).toHaveLength(
    2,
  );
});

it('fills the existing answer for an answered inquiry', async () => {
  mockServer({ '/inquiries/9': ok(answered('이미 답했어요')) });

  renderAdmin(<InquiryDetail inquiryId={9} />);

  expect(await screen.findByLabelText('답변')).toHaveValue('이미 답했어요');
  expect(screen.getByText('답변을 고쳐도 알림은 다시 가지 않아요.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '답변 고치기' })).toBeEnabled();
});

it('shows the message and refetches when another admin got there first', async () => {
  // given: 보내는 사이 문의가 지워졌다
  let gone = false;
  const server = mockServer({
    '/inquiries/9': () => (gone ? fail(404, 'COMMON_NOT_FOUND', '없는 문의예요') : ok(inquiry())),
    'PUT /inquiries/9/answer': () => {
      gone = true;
      return fail(404, 'COMMON_NOT_FOUND', '없는 문의예요');
    },
  });
  renderAdmin(<InquiryDetail inquiryId={9} />);
  await userEvent.type(await screen.findByLabelText('답변'), '답');

  // when
  await userEvent.click(screen.getByRole('button', { name: '답변 보내기' }));

  // then
  expect(await screen.findByRole('heading', { name: '문의를 찾을 수 없어요' })).toBeInTheDocument();
  await waitFor(() =>
    expect(server.calls.filter((c) => c.path === '/inquiries/9').length).toBeGreaterThan(1),
  );
});

it('shows not-found for an invalid id', () => {
  renderAdmin(<InquiryDetail inquiryId={null} />);

  expect(screen.getByRole('heading', { name: '문의를 찾을 수 없어요' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '문의 목록으로' })).toHaveAttribute(
    'href',
    '/admin/inquiries',
  );
});

it('shows not-found on 404', async () => {
  mockServer({ '/inquiries/9': fail(404, 'COMMON_NOT_FOUND', '없는 문의예요') });

  renderAdmin(<InquiryDetail inquiryId={9} />);

  expect(await screen.findByRole('heading', { name: '문의를 찾을 수 없어요' })).toBeInTheDocument();
});
