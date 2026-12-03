'use client';

import { useId, useState } from 'react';

import { useQuery } from '@tanstack/react-query';

import { SectionError } from '@/components/admin/SectionError';
import { Field, describedBy, inputClass, wrapClass } from '@/components/admin/meetups/MeetupShared';
import { adminButtonClass } from '@/components/admin/styles';
import { useAdminMutation } from '@/hooks/use-admin-mutation';
import { PUBLIC_APP_SETTINGS_KEY } from '@/hooks/use-app-settings';
import { appSettingApi } from '@/lib/app-setting-api';
import { ApiError } from '@/lib/api-error';
import type { AppSettingsResponse, AppSettingsUpdateRequest } from '@/types/api/app-setting';

export const ADMIN_SETTINGS_KEY = ['admin', 'settings'] as const;

const URL_ERROR = 'https://로 시작하는 주소를 넣어 주세요.';
const HELPER = '비우면 앱에서 이 링크가 보이지 않아요.';

/** 빈 칸은 null(지움). 아니면 공백 없는 https 주소여야 한다. 잘못이면 undefined. */
function parse(value: string): string | null | undefined {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  return /^https:\/\/\S+$/.test(trimmed) ? trimmed : undefined;
}

function Fields({ settings }: { settings: AppSettingsResponse }) {
  const id = useId();
  const [somoim, setSomoim] = useState(settings.somoimJoinUrl ?? '');
  const [store, setStore] = useState(settings.smartstoreUrl ?? '');
  const [invalid, setInvalid] = useState<{ somoim: boolean; store: boolean }>({
    somoim: false,
    store: false,
  });
  const save = useAdminMutation(
    (body: AppSettingsUpdateRequest) => appSettingApi.update(body),
    [PUBLIC_APP_SETTINGS_KEY],
    {
      success: '저장했어요',
      awaitInvalidate: [ADMIN_SETTINGS_KEY],
      onSuccess: (saved) => {
        setSomoim(saved.somoimJoinUrl ?? '');
        setStore(saved.smartstoreUrl ?? '');
      },
    },
  );

  const serverFields = save.error instanceof ApiError ? save.error.fields : [];
  const serverReason = (field: string) => serverFields.find((f) => f.field === field)?.reason;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (save.isPending) {
      return;
    }
    const somoimJoinUrl = parse(somoim);
    const smartstoreUrl = parse(store);
    const next = { somoim: somoimJoinUrl === undefined, store: smartstoreUrl === undefined };
    setInvalid(next);
    if (somoimJoinUrl === undefined || smartstoreUrl === undefined) {
      return;
    }
    save.mutate({ somoimJoinUrl, smartstoreUrl });
  }

  const somoimError = invalid.somoim
    ? URL_ERROR
    : save.isError
      ? serverReason('somoimJoinUrl')
      : undefined;
  const storeError = invalid.store
    ? URL_ERROR
    : save.isError
      ? serverReason('smartstoreUrl')
      : undefined;

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <Field id={`${id}-somoim`} label="소모임 가입 링크" helper={HELPER} error={somoimError}>
        <input
          id={`${id}-somoim`}
          type="text"
          inputMode="url"
          maxLength={500}
          value={somoim}
          disabled={save.isPending}
          aria-invalid={somoimError ? true : undefined}
          aria-describedby={describedBy(`${id}-somoim`, true, !!somoimError)}
          onChange={(event) => setSomoim(event.target.value)}
          className={inputClass}
        />
      </Field>
      <Field id={`${id}-store`} label="스마트스토어 링크" helper={HELPER} error={storeError}>
        <input
          id={`${id}-store`}
          type="text"
          inputMode="url"
          maxLength={500}
          value={store}
          disabled={save.isPending}
          aria-invalid={storeError ? true : undefined}
          aria-describedby={describedBy(`${id}-store`, true, !!storeError)}
          onChange={(event) => setStore(event.target.value)}
          className={inputClass}
        />
      </Field>
      <button
        type="submit"
        aria-disabled={save.isPending || undefined}
        className={`${adminButtonClass} self-start`}
      >
        저장
      </button>
    </form>
  );
}

/** 앱에 보이는 외부 링크 설정. 저장은 공개 소개 화면의 값도 바꾼다. */
export function SettingsForm() {
  const query = useQuery({ queryKey: ADMIN_SETTINGS_KEY, queryFn: appSettingApi.getAdmin });
  return (
    <div className={wrapClass}>
      <h1 className="text-2xl font-extrabold tracking-tight">앱 설정</h1>
      {query.data ? (
        <Fields settings={query.data} />
      ) : query.isError ? (
        <SectionError
          title="설정을 불러오지 못했어요"
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <p role="status" className="text-sm text-muted">
          불러오는 중…
        </p>
      )}
    </div>
  );
}
