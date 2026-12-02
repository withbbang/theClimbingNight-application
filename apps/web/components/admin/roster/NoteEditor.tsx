'use client';

import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';

import { adminButtonClass, adminGhostButtonClass } from '@/components/admin/styles';
import { useUpdateNote } from '@/hooks/use-admin-roster';
import type { RosterMemberResponse } from '@/types/api/roster';

export const NOTE_MAX_LENGTH = 200;

/**
 * 한 줄의 메모. "메모 수정" 버튼은 고치는 동안에도 남겨 두어 저장·취소 뒤에 초점을 되돌린다.
 * 저장하면 공백만 남은 메모는 지운 것으로 본다(null).
 */
export function NoteEditor({ roster }: { roster: RosterMemberResponse }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const editButton = useRef<HTMLButtonElement>(null);

  function finish() {
    setEditing(false);
    editButton.current?.focus();
  }

  const save = useUpdateNote(finish);

  function open() {
    setDraft(roster.note ?? '');
    setEditing(true);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (save.isPending) {
      return;
    }
    const note = draft.trim();
    save.mutate({ id: roster.id, note: note === '' ? null : note });
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && !event.nativeEvent.isComposing && !save.isPending) {
      event.stopPropagation();
      finish();
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex flex-wrap items-center gap-x-3">
        {roster.note ? <span>{roster.note}</span> : <span className="text-muted">—</span>}
        <button
          ref={editButton}
          type="button"
          aria-expanded={editing}
          onClick={open}
          className="rounded-md px-1.5 py-0.5 text-sm font-semibold text-muted underline underline-offset-4 hover:text-text"
        >
          메모 수정
        </button>
      </div>
      {editing && (
        <form onSubmit={submit} onKeyDown={onKeyDown} className="flex w-full flex-wrap gap-2">
          <input
            autoFocus
            aria-label={`${roster.somoimNickname} 메모`}
            maxLength={NOTE_MAX_LENGTH}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            className="min-h-10 min-w-48 flex-1 rounded-xl border border-border/40 bg-background px-3 py-2 text-sm"
          />
          {/* 처리 중에도 초점이 빠지지 않게 aria-disabled. 다시 누르는 것은 submit이 막는다. */}
          <button
            type="submit"
            aria-disabled={save.isPending || undefined}
            className={adminButtonClass}
          >
            저장
          </button>
          <button
            type="button"
            aria-disabled={save.isPending || undefined}
            onClick={() => {
              if (!save.isPending) {
                finish();
              }
            }}
            className={adminGhostButtonClass}
          >
            취소
          </button>
        </form>
      )}
    </div>
  );
}
