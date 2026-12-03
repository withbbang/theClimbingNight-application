import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { renderAdmin } from '@/components/admin/roster/__tests__/fixtures';
import { SettingsForm } from '@/components/admin/settings/SettingsForm';
import { mockServer, ok } from '@/test-utils/server';

const current = { somoimJoinUrl: 'https://somoim.co.kr/abc', smartstoreUrl: null };

async function open() {
  renderAdmin(<SettingsForm />);
  await screen.findByLabelText('소모임 가입 링크');
}

describe('SettingsForm', () => {
  it('fills the current values and limits length', async () => {
    mockServer({ '/app-settings': ok(current) });

    await open();

    expect(screen.getByLabelText('소모임 가입 링크')).toHaveValue('https://somoim.co.kr/abc');
    expect(screen.getByLabelText('스마트스토어 링크')).toHaveValue('');
    expect(screen.getByLabelText('스마트스토어 링크')).toHaveAttribute('maxlength', '500');
    expect(screen.getAllByText('비우면 앱에서 이 링크가 보이지 않아요.')).toHaveLength(2);
  });

  it('blocks non-https or spaced values before saving', async () => {
    const server = mockServer({ '/app-settings': ok(current) });
    await open();
    await userEvent.clear(screen.getByLabelText('스마트스토어 링크'));
    await userEvent.type(screen.getByLabelText('스마트스토어 링크'), 'http://store.com');

    await userEvent.click(screen.getByRole('button', { name: '저장' }));

    expect(await screen.findByText('https://로 시작하는 주소를 넣어 주세요.')).toBeInTheDocument();
    expect(server.calls.some((c) => c.method === 'PUT')).toBe(false);

    await userEvent.clear(screen.getByLabelText('스마트스토어 링크'));
    await userEvent.type(screen.getByLabelText('스마트스토어 링크'), 'https://a b');
    await userEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(screen.getByText('https://로 시작하는 주소를 넣어 주세요.')).toBeInTheDocument();
    expect(server.calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('saves a blank field as null and toasts', async () => {
    const server = mockServer({
      '/app-settings': ok(current),
      'PUT /app-settings': ok({ somoimJoinUrl: 'https://new.com', smartstoreUrl: null }),
    });
    await open();
    await userEvent.clear(screen.getByLabelText('소모임 가입 링크'));
    await userEvent.type(screen.getByLabelText('소모임 가입 링크'), 'https://new.com');

    await userEvent.click(screen.getByRole('button', { name: '저장' }));

    expect(await screen.findByText('저장했어요')).toBeInTheDocument();
    const put = server.calls.find((c) => c.method === 'PUT');
    expect(put?.body).toEqual({ somoimJoinUrl: 'https://new.com', smartstoreUrl: null });
  });

  it('shows the API field reason on a 400', async () => {
    mockServer({
      '/app-settings': ok(current),
      'PUT /app-settings': {
        status: 400,
        body: {
          success: false,
          error: {
            code: 'COMMON_VALIDATION_FAILED',
            message: '입력값을 확인해 주세요.',
            fields: [{ field: 'smartstoreUrl', reason: '주소 형식이 아니에요.' }],
          },
        },
      },
    });
    await open();
    await userEvent.type(screen.getByLabelText('스마트스토어 링크'), 'https://x');

    await userEvent.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() => expect(screen.getByText('주소 형식이 아니에요.')).toBeInTheDocument());
    expect(screen.getByLabelText('스마트스토어 링크')).toHaveAttribute('aria-invalid', 'true');
  });
});
