import config from '@/next.config';

it('adds noindex and no-store to admin pages', async () => {
  const rules = (await config.headers?.()) ?? [];

  for (const source of ['/admin', '/admin/:path*']) {
    const rule = rules.find((r) => r.source === source);
    expect(rule?.headers).toEqual(
      expect.arrayContaining([
        { key: 'X-Robots-Tag', value: 'noindex' },
        { key: 'Cache-Control', value: 'no-store' },
      ]),
    );
  }
});

it('keeps frame-ancestors none for every page', async () => {
  const rules = (await config.headers?.()) ?? [];

  expect(rules.find((r) => r.source === '/:path*')?.headers).toContainEqual({
    key: 'Content-Security-Policy',
    value: "frame-ancestors 'none'",
  });
});
