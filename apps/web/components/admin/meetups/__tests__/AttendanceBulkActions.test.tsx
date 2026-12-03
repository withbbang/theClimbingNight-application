import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { renderAdmin } from '@/components/admin/roster/__tests__/fixtures';
import { fail, mockServer, ok, type Reply } from '@/test-utils/server';

import { TableHarness, application, holdFetch } from './detail-fixtures';

// 표 순서와 참석 기록 id 순서를 일부러 다르게 둔다.
const rows = [
  application(31, { somoimNickname: '크림프', attendanceId: 57, attendanceResult: 'ATTENDED' }),
  application(32, { somoimNickname: '슬랩', attendanceId: 55, attendanceResult: 'ATTENDED' }),
  application(33, { somoimNickname: '다이노', attendanceId: 56, attendanceResult: 'NO_SHOW' }),
  application(34, { somoimNickname: '새내기' }),
];

const box = (name: string) => screen.getByRole('checkbox', { name: new RegExp(`^${name}`) });

function serve(bulk: Reply | (() => Reply), list = rows) {
  return mockServer({
    '/meetups/7': ok(null),
    '/meetups/7/applications': ok(list),
    'PUT /meetups/7/attendances': bulk,
  });
}

const puts = (server: { calls: { method: string; body: unknown }[] }) =>
  server.calls.filter((c) => c.method === 'PUT').map((c) => c.body);

it('selects only rows with an attendance record', async () => {
  // given
  serve(ok([]));

  // when
  renderAdmin(<TableHarness stage="ENDED" />);

  // then
  await screen.findByText('크림프');
  expect(box('새내기')).toBeDisabled();
  expect(box('크림프')).toBeEnabled();
  await userEvent.click(screen.getByRole('checkbox', { name: '보이는 줄 모두 고르기' }));
  expect(screen.getByRole('region', { name: '고른 줄 작업' })).toHaveTextContent('3명 골랐어요');
});

it('marks selected as no-show after confirming', async () => {
  // given
  const server = serve(ok([]));
  renderAdmin(<TableHarness stage="ENDED" />);
  await screen.findByText('크림프');
  for (const name of ['크림프', '슬랩', '다이노']) {
    await userEvent.click(box(name));
  }

  // when
  await userEvent.click(screen.getByRole('button', { name: '노쇼로 표시' }));
  const dialog = screen.getByRole('dialog');
  expect(
    within(dialog).getByText(
      '크림프, 슬랩, 다이노를 노쇼로 바꿔요. 한 명마다 블랙리스트에 1회 기록돼요.',
    ),
  ).toBeInTheDocument();
  expect(puts(server)).toEqual([]);
  await userEvent.click(within(dialog).getByRole('button', { name: '노쇼 확정' }));

  // then
  expect(await screen.findByText('3명을 노쇼로 바꿨어요')).toBeInTheDocument();
  expect(puts(server)).toEqual([{ attendanceIds: [55, 56, 57], result: 'NO_SHOW' }]);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(box('크림프')).not.toBeChecked();
  expect(screen.queryByRole('region', { name: '고른 줄 작업' })).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
});

it('marks attended or excused without confirming', async () => {
  // given
  const server = serve(ok([]));
  renderAdmin(<TableHarness stage="ENDED" />);
  await screen.findByText('크림프');
  await userEvent.click(box('다이노'));

  // when
  await userEvent.click(screen.getByRole('button', { name: '참석으로 표시' }));

  // then
  expect(await screen.findByText('1명을 참석으로 바꿨어요')).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(puts(server)).toEqual([{ attendanceIds: [56], result: 'ATTENDED' }]);
  expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();

  // when
  await userEvent.click(box('슬랩'));
  await userEvent.click(screen.getByRole('button', { name: '불참으로 표시' }));

  // then
  expect(await screen.findByText('1명을 불참으로 바꿨어요')).toBeInTheDocument();
  expect(puts(server).at(-1)).toEqual({ attendanceIds: [55], result: 'EXCUSED' });
});

it('allows at most 100 at once', async () => {
  // given
  const many = Array.from({ length: 101 }, (_, i) =>
    application(i + 1, { attendanceId: 1000 + i, attendanceResult: 'ATTENDED' }),
  );
  const server = serve(ok([]), many);
  renderAdmin(<TableHarness stage="ENDED" />);
  await screen.findByText('소모임1');

  // when
  await userEvent.click(screen.getByRole('checkbox', { name: '보이는 줄 모두 고르기' }));

  // then
  expect(screen.getByText('한 번에 100명까지 바꿀 수 있어요.')).toBeInTheDocument();
  for (const name of ['참석으로 표시', '불참으로 표시', '노쇼로 표시']) {
    expect(screen.getByRole('button', { name })).toBeDisabled();
  }
  expect(puts(server)).toEqual([]);
});

it('reports an all-or-nothing failure', async () => {
  // given
  const server = serve(fail(404, 'COMMON_NOT_FOUND', '참석 기록을 찾을 수 없습니다.'));
  renderAdmin(<TableHarness stage="ENDED" />);
  await screen.findByText('크림프');
  await userEvent.click(box('크림프'));
  await userEvent.click(box('슬랩'));

  // when
  await userEvent.click(screen.getByRole('button', { name: '불참으로 표시' }));

  // then
  expect(
    await screen.findByText('아무도 바뀌지 않았어요. 참석 기록을 찾을 수 없습니다.'),
  ).toBeInTheDocument();
  await waitFor(() =>
    expect(
      server.calls.filter((c) => c.method === 'GET' && c.path === '/meetups/7/applications'),
    ).toHaveLength(2),
  );
  expect(box('크림프')).not.toBeChecked();
  expect(box('슬랩')).not.toBeChecked();
});

it('names each row checkbox by the nickname only', async () => {
  // given
  serve(ok([]), [
    application(31, {
      somoimNickname: '크림프',
      attendanceId: 57,
      attendanceResult: 'ATTENDED',
      penaltyTotal: 2,
      penaltyRecent: 1,
    }),
  ]);

  // when
  renderAdmin(<TableHarness stage="ENDED" />);

  // then
  expect(await screen.findByRole('checkbox', { name: '크림프 고르기' })).toBeInTheDocument();
});

it('locks the row attendance buttons while a bulk request is pending', async () => {
  // given
  serve(ok([]));
  const held = holdFetch('/meetups/7/attendances');
  renderAdmin(<TableHarness stage="ENDED" />);
  await screen.findByText('크림프');
  const group = screen.getByRole('group', { name: '슬랩 참석 결과' });
  await userEvent.click(box('크림프'));

  // when
  await userEvent.click(screen.getByRole('button', { name: '불참으로 표시' }));

  // then
  for (const button of within(group).getAllByRole('button')) {
    expect(button).toHaveAttribute('aria-disabled', 'true');
  }

  // when
  held.release();

  // then
  await waitFor(() =>
    expect(within(group).getByRole('button', { name: '불참' })).not.toHaveAttribute(
      'aria-disabled',
    ),
  );
});
