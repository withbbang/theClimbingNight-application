import { useReducedMotion } from 'react-native-reanimated';

import { NetworkStateType, useNetworkState } from 'expo-network';

import { renderHook } from '@testing-library/react-native';

import { useAutoplayAllowed } from '@/hooks/use-autoplay-allowed';
import { useAutoplayPref } from '@/hooks/use-autoplay-pref';

jest.mock('react-native-reanimated', () => ({ useReducedMotion: jest.fn() }));
jest.mock('expo-network', () => ({
  useNetworkState: jest.fn(),
  NetworkStateType: { CELLULAR: 'CELLULAR', WIFI: 'WIFI', UNKNOWN: 'UNKNOWN' },
}));
jest.mock('@/hooks/use-autoplay-pref', () => ({ useAutoplayPref: jest.fn() }));

async function setup(
  reduced: boolean,
  type: NetworkStateType | undefined,
  pref: boolean,
  loaded = true,
) {
  jest.mocked(useReducedMotion).mockReturnValue(reduced);
  jest.mocked(useNetworkState).mockReturnValue({ type } as never);
  jest.mocked(useAutoplayPref).mockReturnValue({
    autoplayOnCellular: pref,
    loaded,
    setAutoplayOnCellular: jest.fn(),
  });
  return (await renderHook(() => useAutoplayAllowed())).result.current;
}

describe('useAutoplayAllowed', () => {
  it('is false when reduced motion is on', async () => {
    expect(await setup(true, NetworkStateType.WIFI, true)).toBe(false);
  });

  it('is false on cellular with the setting off', async () => {
    expect(await setup(false, NetworkStateType.CELLULAR, false)).toBe(false);
  });

  it('is true on cellular with the setting on', async () => {
    expect(await setup(false, NetworkStateType.CELLULAR, true)).toBe(true);
  });

  it('is true on wifi even with the setting off', async () => {
    expect(await setup(false, NetworkStateType.WIFI, false)).toBe(true);
  });

  it('is true when the connection type is unknown', async () => {
    expect(await setup(false, undefined, false)).toBe(true);
  });

  it('is false until the stored setting has been read', async () => {
    expect(await setup(false, NetworkStateType.CELLULAR, true, false)).toBe(false);
  });
});
