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
