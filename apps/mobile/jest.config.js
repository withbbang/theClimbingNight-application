/** @type {import('jest').Config} */
module.exports = {
  watchman: false,
  // 캐시가 빈 첫 실행에서는 화면 테스트의 첫 렌더가 라우트 모듈을 변환하느라 5초(기본)를 넘는다.
  // 첫 테스트가 시간 초과로 끊기면 같은 파일의 나머지 테스트가 줄줄이 실패한다.
  testTimeout: 20000,
  preset: 'jest-expo',
  resolver: 'react-native-reanimated/jest/resolver.js',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  transformIgnorePatterns: [
    '/node_modules/(?!(.pnpm|react-native|@react-native|@react-native-community|expo|@expo|phosphor-react-native|@shopify/flash-list|standard-navigation))',
    '/node_modules/react-native-reanimated/plugin/',
    '/node_modules/@react-native/babel-preset/',
  ],
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/$1' },
};
