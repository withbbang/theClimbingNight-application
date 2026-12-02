import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { RosterTable } from '@/components/admin/roster/RosterTable';
import { adminRosterApi } from '@/lib/admin-roster-api';
import { fail, mockServer, ok } from '@/test-utils/server';
import type { PageResponse } from '@/types/api/common';
import type { RosterMemberResponse } from '@/types/api/roster';

import { pageOf, renderAdmin, roster } from './fixtures';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const rowOf = (name: string) => screen.getByText(name).closest('tr') as HTMLElement;

it('searches with debounce and filters by link state', async () => {
  // given
  const server = mockServer({
    '/roster-members?q=&page=0&size=50': pageOf([roster(1)]),
    '/roster-members?q=%EC%B4%9D%EB%AC%B4&page=0&size=50': pageOf([roster(2)]),
    '/roster-members?q=%EC%B4%9D%EB%AC%B4&page=0&size=50&linked=false': pageOf([roster(3)]),
  });
  renderAdmin(<RosterTable />);
  await screen.findByText('소모임1');

  // when
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '총무' } });
  expect(server.paths).toHaveLength(1);
  await act(() => vi.advanceTimersByTimeAsync(299));
  expect(server.paths).toHaveLength(1);
  await act(() => vi.advanceTimersByTimeAsync(1));
  await act(() => vi.advanceTimersByTimeAsync(50));
  vi.useRealTimers();

  // then
  await screen.findByText('소모임2');
  await userEvent.click(screen.getByRole('button', { name: '안 됨' }));
  expect(server.paths.at(-1)).toBe(
    '/roster-members?q=%EC%B4%9D%EB%AC%B4&page=0&size=50&linked=false',
  );
});

it('requests unlinked rows with an empty query', async () => {
  // given
  const server = mockServer({
    '/roster-members?q=&page=0&size=50': pageOf([roster(1)]),
    '/roster-members?q=&page=0&size=50&linked=false': pageOf([roster(3)]),
  });
  renderAdmin(<RosterTable />);
  await screen.findByText('소모임1');

  // when
  await userEvent.click(screen.getByRole('button', { name: '안 됨' }));

  // then
  await screen.findByText('소모임3');
  expect(server.paths.at(-1)).toBe('/roster-members?q=&page=0&size=50&linked=false');
});

it('shows source and link state in words', async () => {
  // given
  mockServer({
    '/roster-members?q=&page=0&size=50': pageOf([
      roster(1, { source: 'IMPORT', userId: null }),
      roster(2, { source: 'APP', userId: 9 }),
    ]),
  });

  // when
  renderAdmin(<RosterTable />);

  // then
  await screen.findByText('소모임1');
  expect(rowOf('소모임1')).toHaveTextContent('CSV');
  expect(rowOf('소모임1')).toHaveTextContent('안 됨');
  expect(rowOf('소모임2')).toHaveTextContent('앱');
  expect(rowOf('소모임2')).toHaveTextContent('연결됨');
});

it('edits a note inline and clears it to null', async () => {
  // given
  const server = mockServer({
    '/roster-members?q=&page=0&size=50': pageOf([roster(5, { note: '이전' })]),
    'PATCH /roster-members/5': ok(roster(5)),
  });
  const user = userEvent.setup();
  renderAdmin(<RosterTable />);
  await screen.findByText('소모임5');
  const row = within(rowOf('소모임5'));

  // when
  await user.click(row.getByRole('button', { name: '메모 수정' }));
  const input = row.getByRole('textbox');
  expect(input).toHaveAttribute('maxLength', '200');
  await user.clear(input);
  await user.type(input, '총무');
  await user.click(row.getByRole('button', { name: '저장' }));

  // then
  expect(await screen.findByText('메모를 저장했어요.')).toBeInTheDocument();
  expect(server.calls.find((c) => c.method === 'PATCH')?.body).toEqual({ note: '총무' });
  await waitFor(() => expect(row.getByRole('button', { name: '메모 수정' })).toHaveFocus());

  // when blank
  await user.click(row.getByRole('button', { name: '메모 수정' }));
  await user.clear(row.getByRole('textbox'));
  await user.type(row.getByRole('textbox'), '   {Enter}');

  // then
  await waitFor(() =>
    expect(server.calls.filter((c) => c.method === 'PATCH').at(-1)?.body).toEqual({ note: null }),
  );
});

it('cancels the note edit with Escape and keeps it open when saving fails', async () => {
  // given
  const server = mockServer({
    '/roster-members?q=&page=0&size=50': pageOf([roster(5, { note: '이전' })]),
    'PATCH /roster-members/5': fail(400, 'VALIDATION_ERROR', '메모는 200자까지예요.'),
  });
  const user = userEvent.setup();
  renderAdmin(<RosterTable />);
  await screen.findByText('소모임5');
  const row = within(rowOf('소모임5'));

  // when
  await user.click(row.getByRole('button', { name: '메모 수정' }));
  await user.type(row.getByRole('textbox'), '추가{Escape}');

  // then
  expect(row.queryByRole('textbox')).toBeNull();
  expect(row.getByRole('button', { name: '메모 수정' })).toHaveFocus();
  expect(server.calls.some((c) => c.method === 'PATCH')).toBe(false);

  // when
  await user.click(row.getByRole('button', { name: '메모 수정' }));
  await user.click(row.getByRole('button', { name: '저장' }));

  // then
  expect(await screen.findByText('메모는 200자까지예요.')).toBeInTheDocument();
  expect(row.getByRole('textbox')).toBeInTheDocument();
});

async function openNoteEditor(routes: Parameters<typeof mockServer>[0] = {}) {
  mockServer({ '/roster-members?q=&page=0&size=50': pageOf([roster(5, { note: '이전' })]), ...routes });
  const user = userEvent.setup();
  renderAdmin(<RosterTable />);
  await screen.findByText('소모임5');
  const row = within(rowOf('소모임5'));
  await user.click(row.getByRole('button', { name: '메모 수정' }));
  return { user, row };
}

it('keeps the note editor open when Escape comes during a composition', async () => {
  // given
  const { row } = await openNoteEditor();

  // when
  fireEvent.keyDown(row.getByRole('textbox'), { key: 'Escape', isComposing: true });

  // then
  expect(row.getByRole('textbox')).toBeInTheDocument();
});

it('closes the note editor on a plain Escape', async () => {
  // given
  const { row } = await openNoteEditor();

  // when
  fireEvent.keyDown(row.getByRole('textbox'), { key: 'Escape' });

  // then
  expect(row.queryByRole('textbox')).toBeNull();
});

let restoreFetch = () => {};
afterEach(() => {
  restoreFetch();
  restoreFetch = () => {};
});

/** 메모 저장(PATCH)을 release()를 부를 때까지 붙잡는다. 끝나면 afterEach에서 fetch를 되돌린다. */
function holdPatch() {
  const served = globalThis.fetch;
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const sent = vi.fn();
  restoreFetch = () => {
    globalThis.fetch = served;
  };
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      sent();
      await gate;
    }
    return served(input, init);
  });
  return { release, sent };
}

async function startSaving() {
  const { user, row } = await openNoteEditor({
    'PATCH /roster-members/5': ok(roster(5, { note: '총무' })),
  });
  const hold = holdPatch();
  await user.type(row.getByRole('textbox'), '총무');
  await user.click(row.getByRole('button', { name: '저장' }));
  await waitFor(() => expect(hold.sent).toHaveBeenCalled());
  return { ...hold, user, row };
}

it('ignores the cancel button while the note is saving', async () => {
  // given
  const { user, row, release } = await startSaving();

  // when
  await user.click(row.getByRole('button', { name: '취소' }));

  // then
  expect(row.getByRole('textbox')).toBeInTheDocument();
  release();
  await waitFor(() => expect(row.queryByRole('textbox')).toBeNull());
});

it('ignores Escape while the note is saving', async () => {
  // given
  const { row, release } = await startSaving();

  // when
  fireEvent.keyDown(row.getByRole('textbox'), { key: 'Escape' });

  // then
  expect(row.getByRole('textbox')).toBeInTheDocument();
  release();
  await waitFor(() => expect(row.queryByRole('textbox')).toBeNull());
});

it('closes the note editor only after the new note is back', async () => {
  // given
  mockServer({ 'PATCH /roster-members/5': ok(roster(5, { note: '총무' })) });
  const page = (note: string): PageResponse<RosterMemberResponse> => ({
    items: [roster(5, { note })],
    page: 0,
    size: 50,
    totalElements: 1,
    totalPages: 1,
  });
  let release: (value: PageResponse<RosterMemberResponse>) => void = () => undefined;
  const search = vi
    .spyOn(adminRosterApi, 'search')
    .mockResolvedValueOnce(page('이전'))
    .mockReturnValueOnce(new Promise((resolve) => (release = resolve)));
  const user = userEvent.setup();
  renderAdmin(<RosterTable />);
  await screen.findByText('소모임5');
  const row = within(rowOf('소모임5'));
  await user.click(row.getByRole('button', { name: '메모 수정' }));
  await user.clear(row.getByRole('textbox'));
  await user.type(row.getByRole('textbox'), '총무');

  // when
  await user.click(row.getByRole('button', { name: '저장' }));

  // then
  await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
  expect(row.getByRole('textbox')).toBeInTheDocument();
  expect(row.getByRole('button', { name: '저장' })).toHaveAttribute('aria-disabled', 'true');
  expect(row.getByRole('button', { name: '저장' })).toBeEnabled();
  await act(async () => release(page('총무')));
  await waitFor(() => expect(row.queryByRole('textbox')).toBeNull());
  expect(row.getByText('총무')).toBeInTheDocument();
  expect(row.queryByText('이전')).toBeNull();
  expect(row.getByRole('button', { name: '메모 수정' })).toHaveFocus();
});

it('links to the penalty history', async () => {
  // given
  mockServer({ '/roster-members?q=&page=0&size=50': pageOf([roster(5)]) });

  // when
  renderAdmin(<RosterTable />);

  // then
  await screen.findByText('소모임5');
  expect(within(rowOf('소모임5')).getByRole('link', { name: /블랙리스트/ })).toHaveAttribute(
    'href',
    '/admin/penalties/5',
  );
});
