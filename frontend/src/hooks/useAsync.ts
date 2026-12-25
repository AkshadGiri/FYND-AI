import { useCallback, useEffect, useRef, useState } from "react";

/** Minimal data hook: load, reload, optional polling while `poll` returns true. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = [], poll?: (d: T) => boolean, intervalMs = 2000) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const reload = useCallback(async () => {
    try { const d = await fnRef.current(); setData(d); setError(null); return d; }
    catch (e) { setError((e as Error).message); return null; }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { setLoading(true); reload(); }, deps); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!poll || !data || !poll(data)) return;
    const t = setTimeout(reload, intervalMs);
    return () => clearTimeout(t);
  }, [data, poll, reload, intervalMs]);

  return { data, error, loading, reload, setData };
}
