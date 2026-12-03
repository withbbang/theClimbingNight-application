import { useState } from 'react';

import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { DataTable, type Column, type SortState } from '@/components/ui/DataTable';
import { renderWithMotion } from '@/test-utils/motion';

interface Member {
  id: number;
  nickname: string;
  attendance: number;
}

const members: Member[] = [
  { id: 1, nickname: '크림프장인', attendance: 11 },
  { id: 2, nickname: '슬랩요정', attendance: 7 },
  { id: 3, nickname: '다이노', attendance: 3 },
];

const columns: Column<Member>[] = [
  { key: 'nickname', header: '앱 닉네임', cell: (m) => m.nickname, sortKey: 'nickname' },
  { key: 'attendance', header: '참석', cell: (m) => m.attendance, numeric: true },
];

function SortableTable({ onSortChange }: { onSortChange: (s: SortState) => void }) {
  const [sort, setSort] = useState<SortState | undefined>();
  return (
    <DataTable
      caption="회원"
      columns={columns}
      rows={members}
      rowKey={(m) => m.id}
      sort={sort}
      onSortChange={(next) => {
        onSortChange(next);
        setSort(next);
      }}
      empty="회원이 없어요"
    />
  );
}

function SelectableTable({
  initial = [],
  onChange,
}: {
  initial?: number[];
  onChange?: (next: Set<number>) => void;
}) {
  const [selected, setSelected] = useState<Set<number>>(new Set(initial));
  return (
    <DataTable
      caption="회원"
      columns={columns}
      rows={members}
      rowKey={(m) => m.id}
      selected={selected}
      onSelectedChange={(next) => {
        onChange?.(next);
        setSelected(next);
      }}
      empty="회원이 없어요"
    />
  );
}

it('sorts by clicking a header', async () => {
  // given
  const user = userEvent.setup();
  const onSortChange = vi.fn();
  renderWithMotion(<SortableTable onSortChange={onSortChange} />);
  const header = screen.getByRole('columnheader', { name: '앱 닉네임' });
  expect(header).toHaveAttribute('aria-sort', 'none');

  // when
  await user.click(within(header).getByRole('button'));

  // then
  expect(onSortChange).toHaveBeenLastCalledWith({ key: 'nickname', dir: 'asc' });
  expect(header).toHaveAttribute('aria-sort', 'ascending');

  await user.click(within(header).getByRole('button'));
  expect(onSortChange).toHaveBeenLastCalledWith({ key: 'nickname', dir: 'desc' });
  expect(header).toHaveAttribute('aria-sort', 'descending');
  expect(screen.getByRole('columnheader', { name: '참석' })).not.toHaveAttribute('aria-sort');
});

it('selects all visible rows from the header checkbox', async () => {
  // given
  const user = userEvent.setup();
  renderWithMotion(<SelectableTable />);
  const all = screen.getByRole('checkbox', { name: '보이는 줄 모두 고르기' });

  // when
  await user.click(all);

  // then
  expect(screen.getByRole('checkbox', { name: '크림프장인' })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: '슬랩요정' })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: '다이노' })).toBeChecked();
  expect(all).toBeChecked();

  await user.click(all);
  expect(screen.getByRole('checkbox', { name: '크림프장인' })).not.toBeChecked();
  expect(all).not.toBeChecked();
});

it('marks the header checkbox indeterminate when some rows are selected', async () => {
  // given
  const user = userEvent.setup();
  renderWithMotion(<SelectableTable />);

  // when
  await user.click(screen.getByRole('checkbox', { name: '슬랩요정' }));

  // then
  const all = screen.getByRole<HTMLInputElement>('checkbox', { name: '보이는 줄 모두 고르기' });
  expect(all.indeterminate).toBe(true);
  expect(all).not.toBeChecked();
});

it('shows loading rows when rows are undefined', () => {
  // when
  renderWithMotion(
    <DataTable
      caption="회원"
      columns={columns}
      rows={undefined}
      rowKey={(m: Member) => m.id}
      empty="회원이 없어요"
    />,
  );

  // then
  const table = screen.getByRole('table', { name: '회원' });
  expect(table).toHaveAttribute('aria-busy', 'true');
  // 머리글 1줄 + 로딩 5줄(스크린리더에는 숨긴다)
  expect(within(table).getAllByRole('row', { hidden: true })).toHaveLength(6);
  expect(within(table).getAllByRole('row')).toHaveLength(1);
});

it('shows the empty state', () => {
  // when
  renderWithMotion(
    <DataTable
      caption="회원"
      columns={columns}
      rows={[]}
      rowKey={(m: Member) => m.id}
      empty="승인할 신청이 없어요"
    />,
  );

  // then
  expect(screen.getByText('승인할 신청이 없어요')).toBeInTheDocument();
  expect(screen.getByRole('table', { name: '회원' })).toHaveAttribute('aria-busy', 'false');
});

it('numeric columns use tabular-nums', () => {
  // when
  renderWithMotion(
    <DataTable
      caption="회원"
      columns={columns}
      rows={members}
      rowKey={(m) => m.id}
      empty="회원이 없어요"
    />,
  );

  // then
  expect(screen.getByRole('cell', { name: '11' })).toHaveClass('tabular-nums');
  expect(screen.getByRole('columnheader', { name: '참석' })).toHaveClass('tabular-nums');
  expect(screen.getByRole('cell', { name: '크림프장인' })).not.toHaveClass('tabular-nums');
});

it('omits aria-sort when sorting is not wired', () => {
  // when
  renderWithMotion(
    <DataTable
      caption="회원"
      columns={columns}
      rows={members}
      rowKey={(m) => m.id}
      sort={{ key: 'nickname', dir: 'asc' }}
      empty="회원이 없어요"
    />,
  );

  // then
  const header = screen.getByRole('columnheader', { name: '앱 닉네임' });
  expect(header).not.toHaveAttribute('aria-sort');
  expect(within(header).queryByRole('button')).not.toBeInTheDocument();
});

it('keeps selections from other pages when toggling the header checkbox', async () => {
  // given
  const user = userEvent.setup();
  const onChange = vi.fn();
  // 99는 다른 페이지에서 고른 줄이다.
  renderWithMotion(<SelectableTable initial={[99]} onChange={onChange} />);
  const all = screen.getByRole('checkbox', { name: '보이는 줄 모두 고르기' });

  // when
  await user.click(all);

  // then
  expect(onChange).toHaveBeenLastCalledWith(new Set([99, 1, 2, 3]));

  await user.click(all);
  expect(onChange).toHaveBeenLastCalledWith(new Set([99]));
});

it('disables every checkbox when selection is disabled', () => {
  // given
  renderWithMotion(
    <DataTable
      caption="회원"
      columns={columns}
      rows={members}
      rowKey={(m) => m.id}
      selected={new Set()}
      onSelectedChange={() => undefined}
      selectionDisabled
      empty="없음"
    />,
  );

  // then
  for (const box of screen.getAllByRole('checkbox')) {
    expect(box).toBeDisabled();
  }
});

it('renders two sort buttons for a column with an extra sort', async () => {
  // given
  const user = userEvent.setup();
  const onSortChange = vi.fn();
  renderWithMotion(
    <DataTable
      caption="회원"
      columns={[
        {
          key: 'p',
          header: '블랙리스트',
          cell: (m) => m.id,
          sortKey: 'total',
          sortLabel: '전체',
          extraSort: { sortKey: 'recent', label: '최근' },
        },
      ]}
      rows={members}
      rowKey={(m) => m.id}
      sort={{ key: 'recent', dir: 'asc' }}
      onSortChange={onSortChange}
      empty="없음"
    />,
  );

  // when
  await user.click(screen.getByRole('button', { name: '블랙리스트 최근 정렬' }));

  // then
  expect(onSortChange).toHaveBeenLastCalledWith({ key: 'recent', dir: 'desc' });
  expect(screen.getByRole('button', { name: '블랙리스트 최근 정렬' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(screen.getByRole('button', { name: '블랙리스트 전체 정렬' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});

it('skips rows that are not selectable', async () => {
  // given
  const user = userEvent.setup();
  const onChange = vi.fn();
  renderWithMotion(
    <DataTable
      caption="회원"
      columns={columns}
      rows={members}
      rowKey={(m) => m.id}
      selected={new Set()}
      onSelectedChange={onChange}
      isSelectable={(m) => m.id !== 2}
      empty="없음"
    />,
  );
  const row = (name: string) =>
    within(screen.getByRole('row', { name: new RegExp(name) })).getByRole('checkbox');

  // then
  expect(row('슬랩요정')).toBeDisabled();
  expect(row('크림프장인')).toBeEnabled();

  // when
  await user.click(screen.getByRole('checkbox', { name: '보이는 줄 모두 고르기' }));

  // then
  expect(onChange).toHaveBeenLastCalledWith(new Set([1, 3]));
});
