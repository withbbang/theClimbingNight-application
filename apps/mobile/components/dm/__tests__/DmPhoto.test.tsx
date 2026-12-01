import { act, render, screen } from '@testing-library/react-native';

import { DmPhoto } from '@/components/dm/DmPhoto';
import { fail, mockServer, ok } from '@/test-utils/app';
import type { DmImageResponse } from '@/types/api/dm';

jest.mock('expo-image', () => ({
  Image: (props: object) =>
    jest.requireActual('react').createElement('Image', { ...props, testID: 'expo-image' }),
}));

const HIDDEN = { includeHiddenElements: true };

const image = (over: Partial<DmImageResponse> = {}): DmImageResponse => ({
  mediaId: 31,
  width: 1080,
  height: 810,
  largeUrl: 'https://r2.test/dm/a/l.webp?X-Amz-Signature=old',
  smallUrl: 'https://r2.test/dm/a/s.webp?X-Amz-Signature=old',
  urlExpiresAt: '2026-12-01T04:00:00Z',
  ...over,
});

const fresh = image({
  largeUrl: 'https://r2.test/dm/a/l.webp?X-Amz-Signature=new',
  smallUrl: 'https://r2.test/dm/a/s.webp?X-Amz-Signature=new',
});

const photo = () => screen.getByTestId('expo-image', HIDDEN);

async function failLoad() {
  await act(async () => {
    photo().props.onError({ error: 'HTTP 403' });
  });
}

it('keys the cache by media id and size with the small photo as placeholder', async () => {
  // given / when
  await render(<DmPhoto image={image()} size="large" placeholderSmall style={{}} />);

  // then
  expect(photo().props.source).toEqual({
    uri: 'https://r2.test/dm/a/l.webp?X-Amz-Signature=old',
    cacheKey: 'dm-31-large',
  });
  expect(photo().props.placeholder).toEqual({
    uri: 'https://r2.test/dm/a/s.webp?X-Amz-Signature=old',
    cacheKey: 'dm-31-small',
  });
});

it('uses the small address for a small photo', async () => {
  // given / when
  await render(<DmPhoto image={image()} size="small" style={{}} />);

  // then
  expect(photo().props.source).toEqual({
    uri: 'https://r2.test/dm/a/s.webp?X-Amz-Signature=old',
    cacheKey: 'dm-31-small',
  });
  expect(photo().props.placeholder).toBeUndefined();
});

it('fetches a new address once when the photo fails to load', async () => {
  // given
  const server = mockServer({
    '/dm/images/31': ok({ mediaId: 31, status: 'READY', messageId: 40, image: fresh }),
  });
  await render(<DmPhoto image={image()} size="large" style={{}} />);

  // when
  await failLoad();

  // then
  expect(server.count('/dm/images/31')).toBe(1);
  expect(photo().props.source).toEqual({
    uri: 'https://r2.test/dm/a/l.webp?X-Amz-Signature=new',
    cacheKey: 'dm-31-large',
  });
});

it('shows a notice when the new address also fails', async () => {
  // given
  const server = mockServer({
    '/dm/images/31': ok({ mediaId: 31, status: 'READY', messageId: 40, image: fresh }),
  });
  await render(<DmPhoto image={image()} size="large" style={{}} />);
  await failLoad();

  // when
  await failLoad();

  // then
  expect(screen.getByText('사진을 불러오지 못했어요')).toBeOnTheScreen();
  expect(screen.queryByTestId('expo-image', HIDDEN)).toBeNull();
  expect(server.count('/dm/images/31')).toBe(1);
});

it('shows a notice when a new address cannot be fetched', async () => {
  // given
  mockServer({ '/dm/images/31': fail(404, 'COMMON_NOT_FOUND', '찾을 수 없어요') });
  await render(<DmPhoto image={image()} size="large" style={{}} />);

  // when
  await failLoad();

  // then
  expect(screen.getByText('사진을 불러오지 못했어요')).toBeOnTheScreen();
});

it('ignores a late new address after the cell moved to another photo', async () => {
  // given: 새 주소 응답이 늦는 사이 칸이 다른 사진으로 재활용된다.
  let answer: () => void = () => {};
  mockServer({
    '/dm/images/31': () =>
      new Promise((resolve) => {
        answer = () => resolve(ok({ mediaId: 31, status: 'READY', messageId: 40, image: fresh }));
      }),
  });
  const view = await render(<DmPhoto image={image()} size="large" style={{}} />);
  await failLoad();
  const other = image({
    mediaId: 32,
    largeUrl: 'https://r2.test/dm/b/l.webp',
    smallUrl: 'https://r2.test/dm/b/s.webp',
  });
  await view.rerender(<DmPhoto image={other} size="large" style={{}} />);

  // when
  await act(async () => {
    answer();
  });

  // then
  expect(photo().props.source).toEqual({
    uri: 'https://r2.test/dm/b/l.webp',
    cacheKey: 'dm-32-large',
  });
});

it('uses the given refresh instead of asking for the member address', async () => {
  // given
  const server = mockServer({});
  const refresh = jest.fn().mockResolvedValue(fresh);
  await render(<DmPhoto image={image()} size="small" style={{}} refresh={refresh} />);

  // when
  await failLoad();

  // then
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(server.calls).toEqual([]);
  expect(photo().props.source).toEqual({
    uri: 'https://r2.test/dm/a/s.webp?X-Amz-Signature=new',
    cacheKey: 'dm-31-small',
  });
});

it('does not ask again when a fresh address for the same photo arrives after a refresh', async () => {
  // given: 새로 받은 목록이 같은 사진의 새 주소를 내려준다.
  const refresh = jest.fn().mockResolvedValue(fresh);
  const view = await render(<DmPhoto image={image()} size="small" style={{}} refresh={refresh} />);
  await failLoad();
  const newer = image({
    largeUrl: 'https://r2.test/dm/a/l.webp?X-Amz-Signature=newer',
    smallUrl: 'https://r2.test/dm/a/s.webp?X-Amz-Signature=newer',
  });
  await view.rerender(<DmPhoto image={newer} size="small" style={{}} refresh={refresh} />);

  // when
  await failLoad();

  // then
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText('사진을 불러오지 못했어요')).toBeOnTheScreen();
});
