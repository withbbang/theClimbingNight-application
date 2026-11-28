/** 사용자에게 그대로 보여 줄 수 있는 영상 오류. 네이티브 모듈 없이 가져올 수 있게 따로 둔다. */
export class VideoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VideoError';
  }
}
