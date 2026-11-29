process.env.EXPO_PUBLIC_API_URL = 'https://api.test';

require('@shopify/flash-list/jestSetup');
require('react-native-reanimated').setUpTests();
require('react-native-gesture-handler/jestSetup');

// jest의 worklets는 웹 구현이라 UI 런타임이 없다. 제스처 핸들러가 이를 설치하다 죽지 않게 한다.
jest.mock('react-native-gesture-handler/src/handlers/gestures/installUIRuntimeBindings', () => ({
  installUIRuntimeBindings: jest.fn(),
}));
jest.mock('react-native-gesture-handler/lib/module/handlers/gestures/installUIRuntimeBindings', () => ({
  installUIRuntimeBindings: jest.fn(),
}));

// 네이티브 알림이 없는 테스트 기본값. 푸시 테스트는 각자 다시 mock한다.
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  useLastNotificationResponse: jest.fn(() => null),
  clearLastNotificationResponse: jest.fn(),
  addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  getPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));

// 네이티브 웹뷰가 없는 테스트 기본값.
jest.mock('react-native-webview', () => require('./test-utils/web-view'));

// 영상 압축기는 네이티브(Nitro) 모듈이라 Jest에서 불러올 수 없다. 작성 화면으로 가는 테스트용 기본값이다.
jest.mock('react-native-compressor', () => ({
  Video: {
    compress: jest.fn(),
    cancelCompression: jest.fn(),
    activateBackgroundTask: jest.fn(() => Promise.resolve(1)),
    deactivateBackgroundTask: jest.fn(() => Promise.resolve()),
  },
  getVideoMetaData: jest.fn(),
  createVideoThumbnail: jest.fn(),
}));

// jest-expo의 expo-network mock은 useNetworkState가 undefined를 돌려준다. 와이파이에 연결된 기본값을 둔다.
jest.mock('expo-network', () => {
  const NetworkStateType = {
    NONE: 'NONE',
    UNKNOWN: 'UNKNOWN',
    CELLULAR: 'CELLULAR',
    WIFI: 'WIFI',
    BLUETOOTH: 'BLUETOOTH',
    ETHERNET: 'ETHERNET',
    WIMAX: 'WIMAX',
    VPN: 'VPN',
    OTHER: 'OTHER',
  };
  const state = { type: NetworkStateType.WIFI, isConnected: true, isInternetReachable: true };
  return {
    NetworkStateType,
    useNetworkState: jest.fn(() => state),
    getNetworkStateAsync: jest.fn(async () => state),
    addNetworkStateListener: jest.fn(() => ({ remove: jest.fn() })),
  };
});

// Skia의 jest 설정은 CanvasKit wasm을 불러와 무겁다. 네이티브 캔버스가 없는 테스트 기본값이다.
jest.mock('@shopify/react-native-skia', () => {
  const { View } = require('react-native');
  return {
    Canvas: View,
    Image: () => null,
    ColorMatrix: () => null,
    Rect: () => null,
    Group: View,
    Skia: {},
    useImage: jest.fn(() => null),
    ImageFormat: { JPEG: 3, PNG: 4 },
  };
});
