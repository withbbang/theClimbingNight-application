import { deleteAsync } from 'expo-file-system/legacy';
import type { ImagePickerAsset } from 'expo-image-picker';
import { Video, createVideoThumbnail, getVideoMetaData } from 'react-native-compressor';

import {
  MAX_VIDEO_BYTES,
  VideoError,
  checkVideoAsset,
  discardVideoFiles,
  prepareVideo,
} from '@/lib/prepare-video';

jest.mock('expo-file-system/legacy', () => ({ deleteAsync: jest.fn(() => Promise.resolve()) }));

jest.mock('react-native-compressor', () => ({
  Video: { compress: jest.fn() },
  getVideoMetaData: jest.fn(),
  createVideoThumbnail: jest.fn(),
}));

const compress = Video.compress as jest.Mock;
const metaData = getVideoMetaData as jest.Mock;
const thumbnail = createVideoThumbnail as jest.Mock;

const TOO_LONG = '3분 이하 영상만 올릴 수 있어요. 갤러리에서 잘라서 다시 골라 주세요.';
const FAILED = '영상을 준비하지 못했어요. 다른 영상을 골라 주세요.';
const TOO_BIG = '영상이 너무 커서 올릴 수 없어요. 더 짧게 잘라서 골라 주세요.';

const asset = (duration?: number | null): ImagePickerAsset => ({
  uri: 'file:///picked/v.mov',
  width: 1080,
  height: 1920,
  duration,
});

beforeEach(() => {
  jest.mocked(deleteAsync).mockClear();
  compress.mockReset().mockResolvedValue('file:///cache/out.mp4');
  metaData.mockReset().mockResolvedValue({
    extension: 'mp4',
    size: 5_000_000,
    duration: 12.3,
    width: 720,
    height: 1280,
  });
  thumbnail.mockReset().mockResolvedValue({ path: 'file:///cache/thumb.jpeg' });
});

describe('checkVideoAsset', () => {
  it('allows exactly 180,500ms', async () => {
    await expect(checkVideoAsset(asset(180_500))).resolves.toBe(180_500);
  });

  it('rejects 180,501ms', async () => {
    await expect(checkVideoAsset(asset(180_501))).rejects.toThrow(TOO_LONG);
    await expect(checkVideoAsset(asset(180_501))).rejects.toBeInstanceOf(VideoError);
  });

  it('reads the length from the file metadata when the picker gives none', async () => {
    // given: 메타데이터는 초 단위
    metaData.mockResolvedValue({ size: 1, duration: 180.5, width: 1, height: 1, extension: 'mov' });

    // when / then
    await expect(checkVideoAsset(asset(null))).resolves.toBe(180_500);
    expect(metaData).toHaveBeenCalledWith('file:///picked/v.mov');
    metaData.mockResolvedValue({ size: 1, duration: 180.501, width: 1, height: 1, extension: 'mov' });
    await expect(checkVideoAsset(asset(undefined))).rejects.toThrow(TOO_LONG);
  });

  it('fails with the prepare message when the length cannot be read', async () => {
    metaData.mockRejectedValue(new Error('no'));
    await expect(checkVideoAsset(asset(null))).rejects.toThrow(FAILED);
  });
});

describe('prepareVideo', () => {
  it('compresses with the fixed options and reads size and dimensions from the output', async () => {
    // given
    const onProgress = jest.fn();
    const onCancelId = jest.fn();

    // when
    const prepared = await prepareVideo(asset(12_300), onProgress, onCancelId);

    // then
    expect(compress).toHaveBeenCalledWith(
      'file:///picked/v.mov',
      expect.objectContaining({
        compressionMethod: 'manual',
        maxSize: 1280,
        bitrate: 3_500_000,
        preserveMetadata: false,
        getCancellationId: onCancelId,
      }),
      onProgress,
    );
    expect(metaData).toHaveBeenCalledWith('file:///cache/out.mp4');
    expect(prepared).toEqual({
      kind: 'video',
      uri: 'file:///cache/out.mp4',
      width: 720,
      height: 1280,
      byteSize: 5_000_000,
      durationMs: 12_300,
      posterUri: 'file:///cache/thumb.jpeg',
      contentType: 'video/mp4',
    });
  });

  it('accepts exactly 150MB', async () => {
    metaData.mockResolvedValue({ size: MAX_VIDEO_BYTES, duration: 10, width: 720, height: 1280 });
    await expect(prepareVideo(asset(), jest.fn(), jest.fn())).resolves.toMatchObject({
      byteSize: MAX_VIDEO_BYTES,
    });
  });

  it('rejects a result over 150MB', async () => {
    metaData.mockResolvedValue({ size: MAX_VIDEO_BYTES + 1, duration: 10, width: 720, height: 1280 });
    await expect(prepareVideo(asset(), jest.fn(), jest.fn())).rejects.toThrow(TOO_BIG);
  });

  it('fails with the prepare message when compress rejects', async () => {
    compress.mockRejectedValue(new Error('Invalid to call at Released state'));
    const result = prepareVideo(asset(), jest.fn(), jest.fn());
    await expect(result).rejects.toThrow(FAILED);
    await expect(result).rejects.toBeInstanceOf(VideoError);
  });

  it('fails with the prepare message when the result is empty', async () => {
    metaData.mockResolvedValue({ size: 0, duration: 10, width: 720, height: 1280 });
    await expect(prepareVideo(asset(), jest.fn(), jest.fn())).rejects.toThrow(FAILED);
  });

  it('still succeeds without a poster when the thumbnail fails', async () => {
    thumbnail.mockRejectedValue(new Error('no frame'));
    await expect(prepareVideo(asset(), jest.fn(), jest.fn())).resolves.toMatchObject({
      posterUri: null,
    });
  });

  it('deletes the compressed file when the result is too big', async () => {
    // given
    metaData.mockResolvedValue({ size: MAX_VIDEO_BYTES + 1, duration: 10, width: 720, height: 1280 });

    // when
    await prepareVideo(asset(), jest.fn(), jest.fn()).catch(() => {});

    // then
    expect(deleteAsync).toHaveBeenCalledWith('file:///cache/out.mp4', { idempotent: true });
  });

  it('rejects and deletes a compressed result that is too long', async () => {
    // given: 압축본 길이가 상한을 넘음
    metaData.mockResolvedValue({ size: 5_000_000, duration: 181, width: 720, height: 1280 });

    // when / then
    await expect(prepareVideo(asset(), jest.fn(), jest.fn())).rejects.toThrow(TOO_LONG);
    expect(deleteAsync).toHaveBeenCalledWith('file:///cache/out.mp4', { idempotent: true });
  });

  it('keeps the compressed file when it is ready', async () => {
    await prepareVideo(asset(), jest.fn(), jest.fn());
    expect(deleteAsync).not.toHaveBeenCalled();
  });

  it('turns a bare poster path into a file URI', async () => {
    // given: iOS 썸네일은 경로만 준다.
    thumbnail.mockResolvedValue({ path: '/var/cache/thumb.jpeg' });

    // when / then
    await expect(prepareVideo(asset(), jest.fn(), jest.fn())).resolves.toMatchObject({
      posterUri: 'file:///var/cache/thumb.jpeg',
    });
  });
});

describe('discardVideoFiles', () => {
  it('deletes the compressed file and the poster', () => {
    discardVideoFiles({
      kind: 'video',
      uri: 'file:///cache/out.mp4',
      width: 1,
      height: 1,
      byteSize: 1,
      durationMs: 1,
      posterUri: 'file:///cache/thumb.jpeg',
      contentType: 'video/mp4',
    });
    expect(deleteAsync).toHaveBeenCalledWith('file:///cache/out.mp4', { idempotent: true });
    expect(deleteAsync).toHaveBeenCalledWith('file:///cache/thumb.jpeg', { idempotent: true });
  });
});
