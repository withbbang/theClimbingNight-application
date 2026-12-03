'use client';

import { useId, type ReactNode } from 'react';

import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { CaretUpIcon } from '@phosphor-icons/react/dist/csr/CaretUp';
import { CaretUpDownIcon } from '@phosphor-icons/react/dist/csr/CaretUpDown';
import { motion } from 'motion/react';

/**
 * 한 열에 정렬이 둘일 때. 머리글은 글자 하나와 정렬 버튼 둘("전체"·"최근")로 나뉜다.
 * 첫째는 sortKey와 sortLabel, 둘째는 extraSort다.
 */
type TwoSorts =
  | { sortLabel?: undefined; extraSort?: undefined }
  | { sortLabel: string; extraSort: { sortKey: string; label: string } };

export type Column<T> = ColumnBase<T> & TwoSorts;

interface ColumnBase<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** 있으면 머리글을 눌러 이 키로 정렬한다. */
  sortKey?: string;
  /** 오른쪽 정렬과 tabular-nums. */
  numeric?: boolean;
}

export type SortState = { key: string; dir: 'asc' | 'desc' };

export interface DataTableProps<T> {
  /** 화면에서는 숨기고 스크린리더에만 읽힌다. */
  caption: string;
  columns: Column<T>[];
  /** undefined면 로딩 줄 5개를 보여 준다. */
  rows: T[] | undefined;
  rowKey: (row: T) => number;
  sort?: SortState;
  onSortChange?: (sort: SortState) => void;
  /** 둘 다 주면 맨 앞에 고르기 열이 생긴다. */
  selected?: ReadonlySet<number>;
  onSelectedChange?: (next: Set<number>) => void;
  /** 고르기를 잠근다(목록이 바뀌는 중 등). 줄을 고르는 체크박스가 모두 꺼진다. */
  selectionDisabled?: boolean;
  /** 없으면 모두 고를 수 있다. 고를 수 없는 줄은 체크박스가 꺼지고, 머리글 체크박스는 고를 수 있는 줄만 대상으로 한다. */
  isSelectable?: (row: T) => boolean;
  /** 줄을 고르는 체크박스의 접근 이름. 없으면 첫 열 전체를 이름으로 읽는다(첫 열에 링크 등이 있으면 이 값을 준다). */
  rowLabel?: (row: T) => string;
  empty: ReactNode;
}

const LOADING_ROWS = 5;
// 한 페이지(50줄)가 다 들어와도 0.4초를 넘지 않게 끊는다.
const STAGGER_SECONDS = 0.025;
const STAGGER_MAX = 16;

const cellPad = 'px-3 py-2.5';
// 노랑(accent)은 흰 표면에서 1.5:1이라 비텍스트 대비 3:1에 못 미친다. 글자색은 라이트 15.5:1, 다크 13.8:1이다.
const checkboxClass = 'size-4 cursor-pointer accent-text align-middle';

// 정렬을 바꿀 수 없는 머리글에는 정렬 상태를 알리지 않는다.
function ariaSort(
  column: { sortKey?: string; extraSort?: { sortKey: string } },
  sort: SortState | undefined,
  sortable: boolean,
) {
  if (!column.sortKey || !sortable) {
    return undefined;
  }
  if (!sort || (sort.key !== column.sortKey && sort.key !== column.extraSort?.sortKey)) {
    return 'none';
  }
  return sort.dir === 'asc' ? 'ascending' : 'descending';
}

export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  sort,
  onSortChange,
  selected,
  onSelectedChange,
  selectionDisabled = false,
  rowLabel,
  isSelectable,
  empty,
}: DataTableProps<T>) {
  const id = useId();
  const selectable = selected !== undefined && onSelectedChange !== undefined;
  const span = columns.length + (selectable ? 1 : 0);

  const canPick = (row: T) => isSelectable?.(row) ?? true;
  const visibleKeys = rows?.filter(canPick).map(rowKey) ?? [];
  const pickedCount = selectable ? visibleKeys.filter((k) => selected.has(k)).length : 0;
  const allPicked = visibleKeys.length > 0 && pickedCount === visibleKeys.length;
  const somePicked = pickedCount > 0 && !allPicked;

  function toggleAll() {
    if (!selectable) {
      return;
    }
    const next = new Set(selected);
    for (const key of visibleKeys) {
      if (allPicked) {
        next.delete(key);
      } else {
        next.add(key);
      }
    }
    onSelectedChange(next);
  }

  function toggleOne(key: number) {
    if (!selectable) {
      return;
    }
    const next = new Set(selected);
    if (next.has(key)) {
      next.delete(key);
    } else {
      next.add(key);
    }
    onSelectedChange(next);
  }

  function changeSort(sortKey: string) {
    if (!onSortChange) {
      return;
    }
    const dir = sort?.key === sortKey && sort.dir === 'asc' ? 'desc' : 'asc';
    onSortChange({ key: sortKey, dir });
  }

  return (
    <div className="overflow-x-auto rounded-2xl border border-border/40 bg-surface">
      {/* body의 overflow-wrap: anywhere는 열 최소 폭을 글자 하나로 줄여 좁은 화면에서 "동호회/원"처럼 낱말을 쪼갠다. */}
      <table
        aria-busy={rows === undefined}
        className="w-full border-collapse text-left text-sm wrap-break-word"
      >
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-border/40 text-muted">
            {selectable && (
              <th scope="col" className={`${cellPad} w-10`}>
                <input
                  type="checkbox"
                  aria-label="보이는 줄 모두 고르기"
                  className={checkboxClass}
                  checked={allPicked}
                  disabled={selectionDisabled || visibleKeys.length === 0}
                  ref={(el) => {
                    if (el) {
                      el.indeterminate = somePicked;
                    }
                  }}
                  onChange={toggleAll}
                />
              </th>
            )}
            {columns.map((column) => {
              const sortButton = (sortKey: string, label: string, name?: string) => {
                const sorted = sort?.key === sortKey;
                return (
                  <button
                    key={sortKey}
                    type="button"
                    aria-label={name}
                    aria-pressed={name ? sorted : undefined}
                    onClick={() => changeSort(sortKey)}
                    className={`-mx-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:text-text ${
                      sorted ? 'text-text' : ''
                    } ${column.numeric ? 'flex-row-reverse' : ''}`}
                  >
                    {label}
                    {!sorted && <CaretUpDownIcon aria-hidden size={14} />}
                    {sorted && sort?.dir === 'asc' && (
                      <CaretUpIcon aria-hidden size={14} weight="bold" />
                    )}
                    {sorted && sort?.dir === 'desc' && (
                      <CaretDownIcon aria-hidden size={14} weight="bold" />
                    )}
                  </button>
                );
              };
              let headerContent: ReactNode = column.header;
              if (column.sortKey && onSortChange) {
                // 정렬 버튼은 좌우로 -6px씩 넓게 눌리니, 간격이 좁으면 두 버튼의 누르는 곳이 겹친다.
                headerContent = column.extraSort ? (
                  <span className="inline-flex items-center gap-4">
                    {column.header}
                    {sortButton(
                      column.sortKey,
                      column.sortLabel ?? '',
                      `${column.header} ${column.sortLabel} 정렬`,
                    )}
                    {sortButton(
                      column.extraSort.sortKey,
                      column.extraSort.label,
                      `${column.header} ${column.extraSort.label} 정렬`,
                    )}
                  </span>
                ) : (
                  sortButton(column.sortKey, column.header)
                );
              }
              return (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={ariaSort(column, sort, onSortChange !== undefined)}
                  className={`${cellPad} font-semibold whitespace-nowrap ${
                    column.numeric ? 'text-right tabular-nums' : ''
                  }`}
                >
                  {headerContent}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows === undefined &&
            Array.from({ length: LOADING_ROWS }, (_, i) => (
              <tr key={i} aria-hidden className="border-b border-border/20 last:border-0">
                {Array.from({ length: span }, (_, j) => (
                  <td key={j} className={cellPad}>
                    <span className="block h-4 animate-pulse rounded-md bg-hold-off motion-reduce:animate-none" />
                  </td>
                ))}
              </tr>
            ))}
          {rows?.length === 0 && (
            <tr>
              <td colSpan={span} className="px-3 py-12 text-center text-muted">
                {empty}
              </td>
            </tr>
          )}
          {rows?.map((row, index) => {
            const key = rowKey(row);
            const pickable = canPick(row);
            const picked = selectable && pickable && selected.has(key);
            const labelId = `${id}-row-${key}`;
            return (
              <motion.tr
                key={key}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.24,
                  ease: [0.16, 1, 0.3, 1],
                  delay: Math.min(index, STAGGER_MAX) * STAGGER_SECONDS,
                }}
                data-selected={picked || undefined}
                className="border-b border-border/20 last:border-0 hover:bg-background/60 data-selected:bg-accent/15"
              >
                {selectable && (
                  <td className={cellPad}>
                    <input
                      type="checkbox"
                      aria-label={rowLabel?.(row)}
                      aria-labelledby={rowLabel ? undefined : labelId}
                      className={checkboxClass}
                      checked={picked}
                      disabled={selectionDisabled || !pickable}
                      onChange={() => toggleOne(key)}
                    />
                  </td>
                )}
                {columns.map((column, i) => (
                  <td
                    key={column.key}
                    id={i === 0 ? labelId : undefined}
                    className={`${cellPad} ${column.numeric ? 'text-right tabular-nums' : ''}`}
                  >
                    {column.cell(row)}
                  </td>
                ))}
              </motion.tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
