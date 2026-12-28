import { useCallback, useEffect, useRef, useState } from "react";

export interface Load<T> {
  /** null: nothing to show yet. */
  data: T | null;
  failed: boolean;
  loading: boolean;
  reload: () => Promise<void>;
}

/**
 * One card's own data. `key` says whose it is: another one (the parent picks
 * another child) drops what is shown; none asks nothing. After a failed
 * refresh the last data stays.
 */
export function useLoad<T>(key: string | undefined, fetcher: () => Promise<T>): Load<T> {
  const [state, setState] = useState<{ key?: string; data: T | null; failed: boolean }>({ data: null, failed: false });
  const [loading, setLoading] = useState(false);
  const latest = useRef(0);
  const ask = useRef(fetcher);
  ask.current = fetcher;

  const reload = useCallback(async () => {
    const id = ++latest.current;
    if (!key) return;
    setLoading(true);
    try {
      const data = await ask.current();
      if (id === latest.current) setState({ key, data, failed: false });
    } catch {
      if (id === latest.current) {
        setState((prev) => ({ key, data: prev.key === key ? prev.data : null, failed: true }));
      }
    } finally {
      if (id === latest.current) setLoading(false);
    }
  }, [key]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const mine = state.key === key;
  return {
    data: mine ? state.data : null,
    failed: mine && state.failed,
    // Asked in an effect: the first drawing already counts as loading
    loading: !!key && (loading || !mine),
    reload,
  };
}
