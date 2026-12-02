'use client';

import { useId, useRef, useState, type ChangeEvent } from 'react';

import { UploadSimpleIcon } from '@phosphor-icons/react/dist/csr/UploadSimple';

import { adminButtonClass } from '@/components/admin/styles';
import { useImportCsv } from '@/hooks/use-admin-roster';
import { ApiError } from '@/lib/api-error';
import type { RosterImportResponse } from '@/types/api/roster';

export const MAX_CSV_BYTES = 1024 * 1024;

function ResultTable({
  caption,
  empty,
  head,
  rows,
}: {
  caption: string;
  empty: string;
  head: string[];
  rows: string[][];
}) {
  const headingId = useId();
  return (
    <div className="flex flex-col gap-2">
      <h3 id={headingId} className="font-semibold">
        {caption}
      </h3>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">{empty}</p>
      ) : (
        <div className="max-h-72 overflow-auto rounded-xl bg-background">
          <table aria-labelledby={headingId} className="w-full text-left text-sm">
            <thead>
              <tr>
                {head.map((name) => (
                  <th key={name} scope="col" className="px-3 py-2 font-semibold text-muted">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={index} className="border-t border-border/20">
                  {row.map((cell, cellIndex) => (
                    <td key={cellIndex} className="px-3 py-2 tabular-nums">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** 명부 CSV 올리기. 결과는 다음 업로드나 화면을 떠날 때까지 남긴다. */
export function CsvImport() {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [result, setResult] = useState<RosterImportResponse | null>(null);

  const upload = useImportCsv(setResult);

  function onPick(event: ChangeEvent<HTMLInputElement>) {
    // 올리는 중에는 선택을 받지 않는다: 결과와 고른 파일이 엇갈리지 않게.
    // 드롭한 파일도 change로 오니, 입력을 비워 새 이름이 올리는 중인 파일처럼 남지 않게 한다.
    if (upload.isPending) {
      event.target.value = '';
      return;
    }
    const picked = event.target.files?.[0] ?? null;
    upload.reset();
    if (!picked) {
      setFile(null);
      setFileError(null);
      return;
    }
    if (!picked.name.toLowerCase().endsWith('.csv')) {
      setFile(null);
      setFileError('CSV 파일을 골라 주세요.');
    } else if (picked.size > MAX_CSV_BYTES) {
      setFile(null);
      setFileError('1MB 이하 파일만 올릴 수 있어요.');
    } else {
      setFile(picked);
      setFileError(null);
    }
  }

  function submit() {
    if (!file || upload.isPending) {
      return;
    }
    setResult(null);
    upload.mutate(file);
    // 같은 경로를 다시 골라도(UTF-8로 다시 저장한 파일 등) change 이벤트가 오도록 비운다.
    if (input.current) {
      input.current.value = '';
    }
    setFile(null);
  }

  const unknownOutcome =
    upload.error instanceof ApiError && upload.error.code.startsWith('CLIENT_');

  return (
    <section
      aria-labelledby="csv-heading"
      className="flex flex-col gap-4 rounded-2xl bg-surface p-6"
    >
      <div className="flex flex-col gap-1">
        <h2 id="csv-heading" className="text-xl font-extrabold tracking-tight">
          CSV로 명부 올리기
        </h2>
        <p className="text-sm text-muted">
          첫 줄에 &apos;소모임닉네임&apos; 머리글이 있는 UTF-8 CSV, 5,000행까지. 이미 있는 닉네임은
          건너뛰어요.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor={inputId} className="sr-only">
          명부 CSV 파일
        </label>
        <input
          ref={input}
          id={inputId}
          type="file"
          accept=".csv,text/csv"
          onChange={onPick}
          // 올리는 중에는 선택 창을 열지 않는다. 고른 파일은 올리기를 누를 때 입력에서 비우므로, 막지 않으면 새 이름이 올리는 중인 파일처럼 보인다.
          onClick={(event) => {
            if (upload.isPending) event.preventDefault();
          }}
          aria-disabled={upload.isPending || undefined}
          className="min-h-10 min-w-0 flex-1 rounded-xl border border-border/40 bg-background px-3 py-2 text-sm file:mr-3 file:font-semibold"
        />
        <button
          type="button"
          onClick={submit}
          disabled={!file && !upload.isPending}
          aria-disabled={upload.isPending || undefined}
          className={adminButtonClass}
        >
          <UploadSimpleIcon aria-hidden size={18} />
          {upload.isPending ? '올리는 중…' : '올리기'}
        </button>
      </div>

      {fileError && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {fileError}
        </p>
      )}
      {unknownOutcome && !result && (
        <p className="text-sm text-muted">
          다시 올려도 이미 있는 닉네임은 건너뛰니 중복되지 않아요.
        </p>
      )}

      {/* 결과가 생기기 전부터 있어야 스크린 리더가 바뀐 내용을 읽는다. 비어 있을 땐 sr-only로 자리만 뺀다. */}
      <div aria-live="polite" className="flex flex-col gap-4 empty:sr-only">
        {result && (
          <>
            <p className="text-lg font-bold">
              <span className="tabular-nums">{result.addedCount}</span>명을 추가했어요
            </p>
            <ResultTable
              caption="건너뛴 줄"
              empty="건너뛴 줄이 없어요"
              head={['줄', '소모임 닉네임', '이유']}
              rows={result.skipped.map((row) => [String(row.line), row.somoimNickname, row.reason])}
            />
            <ResultTable
              caption="오류"
              empty="오류가 없어요"
              head={['줄', '이유']}
              rows={result.errors.map((row) => [String(row.line), row.reason])}
            />
          </>
        )}
      </div>
    </section>
  );
}
