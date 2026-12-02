'use client';

import { useCallback, useEffect, useRef, type ReactNode } from 'react';

import { LockSimpleIcon } from '@phosphor-icons/react/dist/csr/LockSimple';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter } from 'next/navigation';

import { useAdminMe } from '@/hooks/use-admin-me';
import { adminAuthApi } from '@/lib/admin-auth-api';
import { isAuthRequired, isForbidden } from '@/lib/api-error';
import { errorMessage } from '@/lib/error-message';

import { Rail } from './Rail';
import { SmallScreenNotice } from './SmallScreenNotice';
import { adminButtonClass, adminGhostButtonClass } from './styles';
import { useToast } from './Toast';

/** 로그아웃 요청은 401이어도 이미 나간 것이라 전역 401 처리(next를 단 이동)에서 뺀다. */
const LOGOUT_META = { logout: true };

/**
 * 관리자 화면의 틀. 로그인 확인은 클라이언트에서 한다(세션 쿠키가 Path=/api라 Next 서버는 모른다).
 * 어떤 관리자 조회·쓰기든 401이 오면 캐시를 비우고 로그인 화면으로 한 번만 보낸다.
 */
export function AdminShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const client = useQueryClient();
  const toast = useToast();
  const me = useAdminMe();
  const leaving = useRef(false);

  const leave = useCallback(
    (to: string) => {
      if (leaving.current) {
        return;
      }
      leaving.current = true;
      // 다른 계정으로 다시 들어와도 이전 사람의 목록이 보이지 않게 비운다.
      client.clear();
      router.replace(to);
    },
    [client, router],
  );

  const toLogin = useCallback(() => {
    leave(`/admin/login?next=${encodeURIComponent(pathname + window.location.search)}`);
  }, [leave, pathname]);

  useEffect(() => {
    const unsubscribeQueries = client.getQueryCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'error') {
        if (isAuthRequired(event.action.error)) {
          toLogin();
        }
      }
    });
    const unsubscribeMutations = client.getMutationCache().subscribe((event) => {
      if (
        event.type === 'updated' &&
        event.action.type === 'error' &&
        !event.mutation.meta?.logout &&
        isAuthRequired(event.action.error)
      ) {
        toLogin();
      }
    });
    return () => {
      unsubscribeQueries();
      unsubscribeMutations();
    };
  }, [client, toLogin]);

  // 구독보다 먼저 끝난 401도 놓치지 않는다.
  useEffect(() => {
    if (isAuthRequired(me.error)) {
      toLogin();
    }
  }, [me.error, toLogin]);

  const onLogoutError = (error: Error) => {
    if (isAuthRequired(error)) {
      leave('/admin/login');
    } else {
      toast.show(errorMessage(error), 'error');
    }
  };
  const logout = useMutation({
    mutationFn: adminAuthApi.logout,
    meta: LOGOUT_META,
    onSuccess: () => leave('/admin/login'),
    onError: onLogoutError,
  });
  const logoutAll = useMutation({
    mutationFn: adminAuthApi.logoutAll,
    meta: LOGOUT_META,
    onSuccess: () => leave('/admin/login'),
    onError: onLogoutError,
  });
  const loggingOut = logout.isPending || logoutAll.isPending;

  let content: ReactNode;
  if (isForbidden(me.error) || (me.data && me.data.role !== 'ADMIN')) {
    content = <Blocked pending={loggingOut} onLogout={() => logout.mutate()} />;
  } else if (me.data) {
    content = (
      <>
        <Rail
          me={me.data}
          pathname={pathname}
          pending={loggingOut}
          onLogout={() => logout.mutate()}
          onLogoutAll={() => logoutAll.mutate()}
        />
        <main className="min-w-0 flex-1 px-10 py-9">{children}</main>
      </>
    );
  } else if (me.isError && !isAuthRequired(me.error)) {
    content = <LoadFailed message={errorMessage(me.error)} onRetry={() => void me.refetch()} />;
  } else {
    // 처음 확인하는 중이거나 로그인 화면으로 가는 중이다.
    content = <ShellSkeleton />;
  }

  return (
    <>
      <SmallScreenNotice />
      <div data-console className="hidden min-h-dvh md:flex">
        {content}
      </div>
    </>
  );
}

function ShellSkeleton() {
  return (
    <>
      <div aria-hidden className="bg-rail sticky top-0 flex h-dvh w-20 shrink-0 flex-col lg:w-64">
        <div className="flex items-center gap-3 px-7 pt-8 pb-10 max-lg:justify-center max-lg:px-0">
          <span className="hold block size-3.5 opacity-40" />
        </div>
        <div className="flex flex-col gap-3 px-6 max-lg:items-center max-lg:px-0">
          <span className="bg-rail-muted/15 block h-8 w-8 rounded-xl lg:w-40" />
          <span className="bg-rail-muted/15 block h-8 w-8 rounded-xl lg:w-32" />
        </div>
      </div>
      <main aria-busy="true" className="min-w-0 flex-1 px-10 py-9">
        <p className="sr-only">운영진인지 확인하고 있어요</p>
        <div aria-hidden className="flex flex-col gap-4 motion-safe:animate-pulse">
          <span className="bg-hold-off block h-7 w-48 rounded-lg" />
          {[0, 1, 2, 3, 4].map((row) => (
            <span key={row} className="bg-hold-off/70 block h-11 w-full max-w-4xl rounded-xl" />
          ))}
        </div>
      </main>
    </>
  );
}

function Blocked({ pending, onLogout }: { pending: boolean; onLogout: () => void }) {
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <div className="on-rail bg-rail text-rail-text w-full max-w-sm rounded-3xl p-8 shadow-xl">
        <LockSimpleIcon aria-hidden size={36} weight="duotone" className="text-rail-muted" />
        <h1 className="mt-5 text-2xl font-bold">운영진만 볼 수 있어요</h1>
        <p className="text-rail-muted mt-2 text-sm">
          지금 로그인한 계정은 운영진이 아니에요. 운영진 계정의 앱에서 새 코드를 받아 다시 로그인해
          주세요.
        </p>
        <button
          type="button"
          aria-disabled={pending}
          onClick={pending ? undefined : onLogout}
          className={`${adminButtonClass} mt-6 w-full`}
        >
          로그아웃
        </button>
      </div>
    </main>
  );
}

function LoadFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <div className="w-full max-w-sm text-center">
        <h1 className="text-xl font-bold">운영진 정보를 불러오지 못했어요</h1>
        <p className="text-muted mt-2 text-sm">{message}</p>
        <button type="button" onClick={onRetry} className={`${adminGhostButtonClass} mt-6`}>
          다시 시도
        </button>
      </div>
    </main>
  );
}
