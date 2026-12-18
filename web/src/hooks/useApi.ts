import { useCallback, useEffect, useRef, useState } from 'react';
import { describeError, VaultisError } from '../api/vaultis';

export type AsyncState<T> = {
  data: T | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
  setData: (next: T) => void;
};

/**
 * Loads one screen's data. Re-runs when `deps` change or `reload()` is called,
 * and keeps the previous data on screen while refreshing so the layout is stable.
 */
export function useApi<T>(load: () => Promise<T>, deps: readonly unknown[] = []): AsyncState<T> {
  const [data, setDataState] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);

    loadRef
      .current()
      .then((result) => {
        if (alive) {
          setDataState(result);
          setLoading(false);
        }
      })
      .catch((cause: unknown) => {
        if (!alive) return;
        setError(describeError(cause));
        setLoading(false);
        if (cause instanceof VaultisError && cause.code === 'unauthenticated') {
          setDataState(null);
        }
      });

    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);

  const reload = useCallback(() => setNonce((value) => value + 1), []);
  const setData = useCallback((next: T) => setDataState(next), []);

  return { data, loading, error, reload, setData };
}
