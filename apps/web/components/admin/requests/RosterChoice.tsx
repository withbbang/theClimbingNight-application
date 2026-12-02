'use client';

import { useEffect, useId, useState, type ReactNode } from 'react';

import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import { motion } from 'motion/react';

import { useRosterSearch } from '@/hooks/use-admin-requests';
import { isContested, type Choice } from '@/lib/default-choice';
import { errorMessage } from '@/lib/error-message';
import type { MembershipReviewItemResponse } from '@/types/api/membership';
import type { RosterCandidateResponse } from '@/types/api/roster';

const SEARCH_DELAY_MS = 300;
// 표의 체크박스와 같은 색. 노랑은 흰 표면에서 비텍스트 대비 3:1에 못 미친다.
const radioClass = 'mt-0.5 size-4 shrink-0 cursor-pointer accent-text';

interface RadioRowProps {
  name: string;
  checked: boolean;
  disabled: boolean;
  label: string;
  caption?: string | null;
  onSelect: () => void;
}

function RadioRow({ name, checked, disabled, label, caption, onSelect }: RadioRowProps) {
  return (
    <label className="flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-background/60 has-checked:bg-accent/15 has-disabled:cursor-not-allowed">
      <input
        type="radio"
        name={name}
        className={radioClass}
        checked={checked}
        disabled={disabled}
        onChange={onSelect}
      />
      <span className="min-w-0">
        <span className="block leading-tight font-medium">{label}</span>
        {caption && <span className="block text-xs text-muted">{caption}</span>}
      </span>
    </label>
  );
}

interface RosterSearchProps {
  target: string;
  radioName: string;
  /** 위 목록에 이미 보이는 명부. 결과에서 뺀다. */
  shownIds: number[];
  disabled: boolean;
  onSelect: (roster: RosterCandidateResponse) => void;
}

/** 닉네임이 바뀐 사람을 위해 연결되지 않은 명부를 찾는다. 입력을 멈추고 300ms 뒤에 찾는다. */
function RosterSearch({ target, radioName, shownIds, disabled, onSelect }: RosterSearchProps) {
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const query = useRosterSearch(q);

  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);

  let results: ReactNode = null;
  if (q !== '') {
    if (query.data) {
      const { items, totalPages } = query.data;
      const others = items.filter((roster) => !shownIds.includes(roster.id));
      results = (
        <>
          {others.length === 0 ? (
            <p className="px-2 text-xs text-muted">
              {items.length === 0 ? '찾는 명부가 없어요' : '다른 명부가 없어요'}
            </p>
          ) : (
            <div role="radiogroup" aria-label={`${target} 찾은 명부`} className="flex flex-col">
              {others.map((roster) => (
                <RadioRow
                  key={roster.id}
                  name={radioName}
                  checked={false}
                  disabled={disabled}
                  label={roster.somoimNickname}
                  caption={roster.note}
                  onSelect={() => onSelect(roster)}
                />
              ))}
            </div>
          )}
          {totalPages > 1 && (
            <p className="px-2 text-xs text-muted">더 있어요. 닉네임을 더 적어 좁혀 보세요.</p>
          )}
        </>
      );
    } else if (query.isError) {
      results = (
        <p className="flex flex-wrap items-center gap-2 px-2 text-xs text-muted">
          {errorMessage(query.error)}
          <button
            type="button"
            className="font-semibold text-text underline underline-offset-4"
            onClick={() => void query.refetch()}
          >
            다시 시도
          </button>
        </p>
      );
    } else {
      results = <p className="px-2 text-xs text-muted">찾는 중…</p>;
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 480, damping: 34 }}
      className="mt-1 flex flex-col gap-1.5"
    >
      <label className="relative flex items-center">
        <MagnifyingGlassIcon aria-hidden size={16} className="absolute left-2.5 text-muted" />
        <input
          type="search"
          aria-label={`${target} 명부 검색`}
          placeholder="소모임 닉네임"
          maxLength={50}
          // 펼치자마자 바로 적을 수 있게 한다.
          autoFocus
          value={text}
          disabled={disabled}
          onChange={(event) => setText(event.target.value)}
          className="min-h-9 w-full rounded-lg border border-border/40 bg-background py-1.5 pr-2 pl-8 text-sm placeholder:text-muted"
        />
      </label>
      <div aria-live="polite">{results}</div>
    </motion.div>
  );
}

const idOf = (choice: Choice) => (choice === null || choice === 'NEW' ? choice : choice.id);

interface RosterChoiceProps {
  request: MembershipReviewItemResponse;
  choice: Choice;
  disabled: boolean;
  onChange: (choice: Choice) => void;
}

/** 승인할 때 이을 명부를 고른다: 후보들, 새 명부 항목, 또는 찾아서 고른 명부. */
export function RosterChoice({ request, choice, disabled, onChange }: RosterChoiceProps) {
  const radioName = useId();
  const [searching, setSearching] = useState(false);
  const name = request.user.nickname;
  const chosenId = idOf(choice);
  // 찾아서 고른 명부는 검색어가 바뀌어도 보이게 후보 아래에 함께 둔다.
  const rosters =
    choice === null || choice === 'NEW' || request.candidates.some((r) => r.id === chosenId)
      ? request.candidates
      : [...request.candidates, choice];

  return (
    <div className="flex min-w-56 flex-col">
      {isContested(request) && (
        <p className="px-2 pb-1 text-xs font-semibold">
          다른 신청도 이 명부를 기다려요. 누구인지 확인해 주세요.
        </p>
      )}
      <div role="radiogroup" aria-label={`${name} 연결할 명부`} className="flex flex-col">
        {rosters.map((roster) => (
          <RadioRow
            key={roster.id}
            name={radioName}
            checked={chosenId === roster.id}
            disabled={disabled}
            label={roster.somoimNickname}
            caption={roster.note}
            onSelect={() => onChange(roster)}
          />
        ))}
        <RadioRow
          name={radioName}
          checked={choice === 'NEW'}
          disabled={disabled}
          label="새 명부 항목"
          caption="처음 온 동호회원이면 골라요."
          onSelect={() => onChange('NEW')}
        />
      </div>
      {searching ? (
        <RosterSearch
          target={name}
          radioName={radioName}
          shownIds={rosters.map((roster) => roster.id)}
          disabled={disabled}
          onSelect={onChange}
        />
      ) : (
        <button
          type="button"
          aria-label={`${name} 다른 명부 찾기`}
          className="self-start rounded-md px-2 py-1 text-xs font-semibold text-muted underline-offset-4 hover:text-text hover:underline"
          onClick={() => setSearching(true)}
        >
          다른 명부 찾기
        </button>
      )}
    </div>
  );
}
