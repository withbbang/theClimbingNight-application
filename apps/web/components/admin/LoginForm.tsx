'use client';

import { useState, type FormEvent } from 'react';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { useRouter, useSearchParams } from 'next/navigation';

import { adminButtonClass } from '@/components/admin/styles';
import { adminAuthApi, normalizeCode } from '@/lib/admin-auth-api';
import { errorMessage } from '@/lib/error-message';
import { safeNext } from '@/lib/safe-next';

const CODE_LENGTH = 8;
// 앞뒤 공백·하이픈이 섞인 붙여넣기도 받는다. 버튼은 정규화한 8자일 때만 켠다.
const INPUT_MAX_LENGTH = 16;

export function LoginForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const next = safeNext(useSearchParams().get('next'));
  const [input, setInput] = useState('');
  const code = normalizeCode(input);

  const login = useMutation({
    mutationFn: () => adminAuthApi.login(code),
    onSuccess: (me) => {
      queryClient.setQueryData(['admin', 'me'], me);
      router.replace(next);
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (code.length === CODE_LENGTH && !login.isPending) {
      login.mutate();
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.2, 0.9, 0.3, 1] }}
      className="on-rail bg-rail text-rail-text border-rail-muted/25 w-full max-w-sm rounded-3xl border p-8 shadow-xl"
    >
      <form onSubmit={submit} noValidate>
        <span aria-hidden className="hold block size-10" />
        <h1 className="mt-5 text-2xl font-bold">운영진 로그인</h1>
        <p className="text-rail-muted mt-2 text-sm">
          앱 › 내 정보 › 운영진 메뉴 › 웹 로그인에서 받은 코드를 입력해 주세요. 코드는 60초 동안만
          쓸 수 있어요.
        </p>

        <label htmlFor="admin-code" className="mt-8 block text-sm font-semibold">
          로그인 코드
        </label>
        <input
          id="admin-code"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            // 고치기 시작하면 지난 코드의 오류는 더 맞지 않는다.
            if (login.isError) {
              login.reset();
            }
          }}
          autoComplete="one-time-code"
          inputMode="text"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          maxLength={INPUT_MAX_LENGTH}
          placeholder="K7Q2-MX4P"
          aria-invalid={login.isError}
          aria-describedby={login.isError ? 'admin-code-error' : undefined}
          className="border-rail-muted/60 placeholder:text-rail-muted/60 mt-2 block w-full rounded-xl border bg-transparent px-4 py-3 text-center text-2xl font-semibold tracking-[0.2em] tabular-nums uppercase"
        />

        {login.isError && (
          <p id="admin-code-error" role="alert" className="mt-3 text-sm font-medium text-danger">
            {errorMessage(login.error)}
          </p>
        )}

        <button
          type="submit"
          disabled={code.length !== CODE_LENGTH || login.isPending}
          className={`${adminButtonClass} mt-6 w-full`}
        >
          {login.isPending ? '확인하는 중' : '로그인'}
        </button>
      </form>
    </motion.div>
  );
}
