import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { CsvImport } from '@/components/admin/roster/CsvImport';
import { adminRosterApi } from '@/lib/admin-roster-api';
import { networkError, timeoutError } from '@/lib/api-error';
import { fail, mockServer, ok } from '@/test-utils/server';
import type { RosterImportResponse } from '@/types/api/roster';

import { renderAdmin } from './fixtures';

afterEach(() => vi.restoreAllMocks());

const csv = (name = 'roster.csv', size = 10) =>
  new File([new Uint8Array(size)], name, { type: 'text/csv' });

const input = () => screen.getByLabelText('명부 CSV 파일');

async function pickAndUpload(file: File) {
  const user = userEvent.setup({ applyAccept: false });
  await user.upload(input(), file);
  await user.click(screen.getByRole('button', { name: '올리기' }));
}

it('uploads the file as multipart and shows the result', async () => {
  // given
  const server = mockServer({
    'POST /roster-members/import': ok({
      addedCount: 12,
      skipped: [{ line: 3, somoimNickname: '중복이', reason: '이미 있는 닉네임' }],
      errors: [{ line: 7, reason: '닉네임이 비어 있음' }],
    }),
  });
  renderAdmin(<CsvImport />);
  const file = csv();

  const live = screen
    .getByRole('region', { name: 'CSV로 명부 올리기' })
    .querySelector('[aria-live="polite"]') as HTMLElement;
  expect(live).toBeEmptyDOMElement();

  // when
  await pickAndUpload(file);

  // then
  expect(await within(live).findByText(/명을 추가했어요/)).toHaveTextContent('12명을 추가했어요');
  const skipped = within(live).getByRole('table', { name: '건너뛴 줄' });
  expect(skipped.querySelector('caption')).toBeNull();
  expect(within(live).getByRole('table', { name: '오류' })).toBeInTheDocument();
  const sent = server.calls[0].body as FormData;
  expect(sent).toBeInstanceOf(FormData);
  expect(sent.get('file')).toBe(file);
  expect(server.calls[0].headers['Content-Type']).toBeUndefined();
  expect(screen.getByText('중복이')).toBeInTheDocument();
  expect(screen.getByText('이미 있는 닉네임')).toBeInTheDocument();
  expect(screen.getByText('닉네임이 비어 있음')).toBeInTheDocument();
});

it('says when there is nothing skipped or wrong', async () => {
  // given
  mockServer({ 'POST /roster-members/import': ok({ addedCount: 2, skipped: [], errors: [] }) });
  renderAdmin(<CsvImport />);

  // when
  await pickAndUpload(csv());

  // then
  expect(await screen.findByText('건너뛴 줄이 없어요')).toBeInTheDocument();
  expect(screen.getByText('오류가 없어요')).toBeInTheDocument();
});

it('blocks files over 1MB before sending', async () => {
  // given
  const server = mockServer({});
  renderAdmin(<CsvImport />);

  // when
  const user = userEvent.setup({ applyAccept: false });
  await user.upload(input(), csv('big.csv', 1024 * 1024 + 1));

  // then
  expect(screen.getByText('1MB 이하 파일만 올릴 수 있어요.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '올리기' })).toBeDisabled();
  expect(server.calls).toHaveLength(0);
});

it('accepts only .csv files', async () => {
  // given
  const server = mockServer({});
  renderAdmin(<CsvImport />);

  // when
  const user = userEvent.setup({ applyAccept: false });
  await user.upload(input(), csv('roster.xlsx'));

  // then
  expect(input()).toHaveAttribute('accept', '.csv,text/csv');
  expect(screen.getByText('CSV 파일을 골라 주세요.')).toBeInTheDocument();
  expect(server.calls).toHaveLength(0);
});

it('shows the API message for a bad CSV', async () => {
  // given
  mockServer({
    'POST /roster-members/import': fail(
      400,
      'ROSTER_CSV_ENCODING',
      'CSV 파일을 UTF-8로 저장해 다시 올려 주세요.',
    ),
  });
  renderAdmin(<CsvImport />);

  // when
  await pickAndUpload(csv());

  // then
  expect(
    await screen.findByText('CSV 파일을 UTF-8로 저장해 다시 올려 주세요.'),
  ).toBeInTheDocument();
});

it.each([
  ['CLIENT_TIMEOUT', timeoutError()],
  ['CLIENT_NETWORK', networkError()],
])('tells the user an import may have finished after %s', async (_code, error) => {
  // given
  vi.spyOn(adminRosterApi, 'importCsv').mockRejectedValue(error);
  renderAdmin(<CsvImport />);

  // when
  await pickAndUpload(csv());

  // then
  expect(
    await screen.findByText('올라갔는지 확인하지 못했어요. 명부를 검색해 본 뒤 다시 올려 주세요.'),
  ).toBeInTheDocument();
  expect(screen.getByText(/이미 있는 닉네임은 건너뛰니/)).toBeInTheDocument();
});

it('sends again when the same file is chosen again after a failure', async () => {
  // given
  const server = mockServer({
    'POST /roster-members/import': fail(400, 'ROSTER_CSV_ENCODING', 'UTF-8로 저장해 주세요.'),
  });
  renderAdmin(<CsvImport />);
  const file = csv();
  const user = userEvent.setup({ applyAccept: false });

  // when
  await user.upload(input(), file);
  await user.click(screen.getByRole('button', { name: '올리기' }));
  await screen.findByText('UTF-8로 저장해 주세요.');
  await user.upload(input(), file);
  await user.click(screen.getByRole('button', { name: '올리기' }));

  // then
  await waitFor(() => expect(server.calls).toHaveLength(2));
});

it('does not start a second upload when a file is picked while one is running', async () => {
  // given
  const importCsv = vi
    .spyOn(adminRosterApi, 'importCsv')
    .mockReturnValue(new Promise(() => undefined));
  renderAdmin(<CsvImport />);
  const user = userEvent.setup({ applyAccept: false });
  await pickAndUpload(csv());
  expect(screen.getByRole('button', { name: '올리는 중…' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );

  // when
  await user.upload(input(), csv('other.csv'));
  await user.click(screen.getByRole('button', { name: '올리는 중…' }));

  // then
  expect(importCsv).toHaveBeenCalledTimes(1);
});

it('ignores a file picked while an upload is running', async () => {
  // given
  vi.spyOn(adminRosterApi, 'importCsv').mockReturnValue(new Promise(() => undefined));
  renderAdmin(<CsvImport />);
  const user = userEvent.setup({ applyAccept: false });
  await pickAndUpload(csv());

  // when
  await user.upload(input(), csv('notes.txt'));

  // then
  expect(input()).toHaveAttribute('aria-disabled', 'true');
  expect(screen.queryByRole('alert')).toBeNull();
});

it('ignores a file picked by change while uploading and clears the input', async () => {
  // given
  let finish: (value: RosterImportResponse) => void = () => undefined;
  const importCsv = vi.spyOn(adminRosterApi, 'importCsv').mockReturnValue(
    new Promise<RosterImportResponse>((resolve) => {
      finish = resolve;
    }),
  );
  renderAdmin(<CsvImport />);
  await pickAndUpload(csv('first.csv'));

  // when
  fireEvent.change(input(), { target: { files: [csv('other.csv')] } });

  // then
  expect(importCsv).toHaveBeenCalledTimes(1);
  expect((input() as HTMLInputElement).value).toBe('');
  await act(async () => finish({ addedCount: 4, skipped: [], errors: [] }));
  expect(await screen.findByText(/명을 추가했어요/)).toHaveTextContent('4명을 추가했어요');
  expect((importCsv.mock.calls[0][0] as File).name).toBe('first.csv');
});
