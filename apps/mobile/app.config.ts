import type { ExpoConfig } from 'expo/config';

const APP_ID = 'com.theclimbingnight.app';
/** expo.dev 조직 theclimbingnight의 EAS 프로젝트. 비밀값이 아니다. */
const EAS_OWNER = 'theclimbingnight';
const EAS_PROJECT_ID = '6e43f643-ead0-423c-91fe-cbe49f45ea22';
const NAVER_URL_SCHEME = 'theclimbingnightnaver';
const GOOGLE_CLIENT_ID_SUFFIX = '.apps.googleusercontent.com';

type Plugins = NonNullable<ExpoConfig['plugins']>;

/** 키가 없는 제공자의 plugin은 넣지 않는다 (빈 값이면 prebuild가 실패한다). */
function socialPlugins(env: NodeJS.ProcessEnv): Plugins {
  const plugins: Plugins = [];
  // 네이버를 카카오보다 앞에 둔다. 나중에 등록한 plugin이 먼저 실행되고, 네이버는 카카오가 넣은 코드를 고친다.
  if (env.EXPO_PUBLIC_NAVER_CLIENT_ID && env.EXPO_PUBLIC_NAVER_CLIENT_SECRET) {
    plugins.push(['@react-native-seoul/naver-login', { urlScheme: NAVER_URL_SCHEME }]);
    if (!env.EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY) {
      // 카카오가 없으면 네이버가 고칠 URL 처리 메서드가 없으므로 직접 넣는다.
      plugins.push('./plugins/with-open-url');
    }
  }
  const kakaoKey = env.EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY;
  if (kakaoKey) {
    plugins.push([
      '@react-native-kakao/core',
      {
        nativeAppKey: kakaoKey,
        android: { authCodeHandlerActivity: true },
        ios: { handleKakaoOpenUrl: true },
      },
    ]);
  }
  const googleIos = env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  if (env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID && googleIos) {
    const id = googleIos.replace(GOOGLE_CLIENT_ID_SUFFIX, '');
    plugins.push([
      '@react-native-google-signin/google-signin',
      { iosUrlScheme: `com.googleusercontent.apps.${id}` },
    ]);
  }
  return plugins;
}

export default function createConfig(): ExpoConfig {
  const env = process.env;
  return {
    name: '벽헤는밤',
    slug: 'theclimbingnight',
    owner: EAS_OWNER,
    scheme: 'theclimbingnight',
    version: '1.0.0',
    orientation: 'portrait',
    userInterfaceStyle: 'automatic',
    icon: './assets/icon.png',
    ios: {
      bundleIdentifier: APP_ID,
      usesAppleSignIn: true,
      supportsTablet: false,
    },
    android: {
      package: APP_ID,
      adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: '#101A2E' },
      ...(env.GOOGLE_SERVICES_JSON ? { googleServicesFile: env.GOOGLE_SERVICES_JSON } : {}),
    },
    plugins: [
      'expo-router',
      './plugins/with-config-changes',
      'expo-secure-store',
      'expo-image',
      ['expo-video', { supportsBackgroundPlayback: false, supportsPictureInPicture: false }],
      [
        'expo-image-picker',
        {
          photosPermission: '게시물에 올릴 사진과 영상을 고르려고 사진 보관함에 접근해요.',
          // 카메라로 찍어 올리기는 아직 없다.
          cameraPermission: false,
          microphonePermission: false,
        },
      ],
      'expo-apple-authentication',
      ['expo-notifications', { color: '#FFC83D', defaultChannel: 'default' }],
      [
        'expo-build-properties',
        {
          android: {
            extraMavenRepos: ['https://devrepo.kakao.com/nexus/content/groups/public/'],
          },
        },
      ],
      [
        'expo-font',
        {
          fonts: ['Regular', 'SemiBold', 'ExtraBold'].map(
            (weight) => `./assets/fonts/Pretendard-${weight}.otf`,
          ),
        },
      ],
      [
        'expo-splash-screen',
        {
          image: './assets/splash-icon.png',
          imageWidth: 200,
          backgroundColor: '#EEF2F8',
          dark: { image: './assets/splash-icon.png', backgroundColor: '#101A2E' },
        },
      ],
      ...socialPlugins(env),
    ],
    experiments: { typedRoutes: true, reactCompiler: true },
    extra: { eas: { projectId: EAS_PROJECT_ID } },
  };
}
