import * as SecureStore from 'expo-secure-store';

import { act, renderHook, waitFor } from '@testing-library/react-native';

import { autoplayPrefStore, useAutoplayPref } from '@/hooks/use-autoplay-pref';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
}));

const store = jest.mocked(SecureStore);

function load() {
  autoplayPrefStore.reset();
  return { useAutoplayPref };
}

beforeEach(() => {
  store.getItemAsync.mockReset().mockResolvedValue(null);
  store.setItemAsync.mockReset().mockResolvedValue(undefined);
});

describe('useAutoplayPref', () => {
  it('defaults to on when nothing is stored', async () => {
    const { useAutoplayPref } = load();
    const { result } = await renderHook(() => useAutoplayPref());
    await waitFor(() => expect(store.getItemAsync).toHaveBeenCalledWith('pref.autoplayOnCellular'));
    expect(result.current.autoplayOnCellular).toBe(true);
  });

  it('reads a stored false', async () => {
    store.getItemAsync.mockResolvedValue('false');
    const { useAutoplayPref } = load();
    const { result } = await renderHook(() => useAutoplayPref());
    await waitFor(() => expect(result.current.autoplayOnCellular).toBe(false));
  });

  it('stores the new value as a string', async () => {
    const { useAutoplayPref } = load();
    const { result } = await renderHook(() => useAutoplayPref());
    await act(() => result.current.setAutoplayOnCellular(false));
    expect(result.current.autoplayOnCellular).toBe(false);
    expect(store.setItemAsync).toHaveBeenCalledWith('pref.autoplayOnCellular', 'false');
  });

  it('keeps the previous value and rejects when saving fails', async () => {
    store.setItemAsync.mockRejectedValue(new Error('disk'));
    const { useAutoplayPref } = load();
    const { result } = await renderHook(() => useAutoplayPref());
    await act(async () => {
      await expect(result.current.setAutoplayOnCellular(false)).rejects.toThrow('disk');
    });
    expect(result.current.autoplayOnCellular).toBe(true);
  });

  it('shares the value between two hooks', async () => {
    const { useAutoplayPref } = load();
    const a = await renderHook(() => useAutoplayPref());
    const b = await renderHook(() => useAutoplayPref());
    await act(() => a.result.current.setAutoplayOnCellular(false));
    expect(b.result.current.autoplayOnCellular).toBe(false);
  });

  it('does not overwrite a value changed while loading', async () => {
    let resolve!: (v: string | null) => void;
    store.getItemAsync.mockReturnValue(new Promise((r) => (resolve = r)));
    const { useAutoplayPref } = load();
    const { result } = await renderHook(() => useAutoplayPref());
    await act(() => result.current.setAutoplayOnCellular(false));
    await act(async () => resolve('true'));
    expect(result.current.autoplayOnCellular).toBe(false);
  });

  it('reports not loaded until the stored value has been read', async () => {
    let resolve!: (v: string | null) => void;
    store.getItemAsync.mockReturnValue(new Promise((r) => (resolve = r)));
    const { useAutoplayPref } = load();
    const { result } = await renderHook(() => useAutoplayPref());
    expect(result.current.loaded).toBe(false);
    await act(async () => resolve('false'));
    expect(result.current.loaded).toBe(true);
    expect(result.current.autoplayOnCellular).toBe(false);
  });

  it('reports loaded even when reading fails', async () => {
    store.getItemAsync.mockRejectedValue(new Error('disk'));
    const { useAutoplayPref } = load();
    const { result } = await renderHook(() => useAutoplayPref());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.autoplayOnCellular).toBe(true);
  });
});
