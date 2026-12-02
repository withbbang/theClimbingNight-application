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

// DM 실시간 연결의 테스트 기본값. 티켓 요청(HTTP) 없이 FakeWebSocket으로 연결을 시도만 하고, 여는 것은 테스트가
// `FakeWebSocket.last().open()`으로 정한다. 그래서 루트의 useDmRealtime이 다른 테스트의 요청 수를 바꾸지 않는다.
// 만든 연결 관리자는 기억해 두고 테스트마다 끊는다(불러오지 않은 테스트에서 모듈을 새로 불러오지 않게).
const mockDmSockets: { stop(): void }[] = [];
jest.mock('@/lib/dm-socket', () => {
  const actual = jest.requireActual('@/lib/dm-socket');
  const { FakeWebSocketImpl } = jest.requireActual('@/test-utils/fake-websocket');
  const dmSocket = actual.createDmSocket({
    fetchTicket: () => Promise.resolve({ ticket: 'test-ticket' }),
    socketUrl: (ticket: string) => `wss://api.test/api/v1/dm/ws?ticket=${ticket}`,
    WebSocketImpl: FakeWebSocketImpl,
  });
  mockDmSockets.push(dmSocket);
  return { ...actual, dmSocket };
});

beforeEach(() => {
  jest.requireActual('@/test-utils/fake-websocket').FakeWebSocket.reset();
});

// 화면이 언마운트되지 않고 끝난 테스트가 있어도 다음 테스트는 끊긴 연결에서 시작한다.
afterEach(() => {
  mockDmSockets.forEach((socket) => socket.stop());
});

// RN의 Jest mock은 AppState.currentState를 함수로 둔다. 실제 앱처럼 앞에 떠 있는 상태를 기본값으로 둔다.
require('react-native').AppState.currentState = 'active';
