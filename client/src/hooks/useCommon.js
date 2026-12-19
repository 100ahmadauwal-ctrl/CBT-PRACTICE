import { useEffect, useMemo, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';

export function useDebounce(value, delay = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

export function useOnline() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

/** School name and logo for headers and the login page. */
export function useSchool() {
  return useQuery({
    queryKey: ['settings', 'public'],
    queryFn: () => api.get('/settings/public').then((r) => r.data),
    staleTime: 10 * 60 * 1000,
  });
}

/**
 * Table state kept in the URL (page, search and filters), so the back button
 * and shared links keep the same view.
 */
export function useTableState(defaults = {}) {
  const [params, setParams] = useSearchParams();
  const state = useMemo(() => {
    const out = { page: 1, q: '', ...defaults };
    params.forEach((v, k) => {
      out[k] = k === 'page' ? Number(v) || 1 : v;
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const update = useCallback(
    (changes) => {
      const next = new URLSearchParams(params);
      Object.entries(changes).forEach(([k, v]) => {
        if (v === undefined || v === null || v === '' || (k === 'page' && v === 1)) next.delete(k);
        else next.set(k, String(v));
      });
      // Changing a filter returns to the first page
      if (!('page' in changes)) next.delete('page');
      setParams(next, { replace: true });
    },
    [params, setParams]
  );
  return [state, update];
}

/** Server time offset so countdowns follow the server clock, not the device clock. */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/**
 * A search box tied to the `q` URL parameter: typing updates the box at once
 * and the URL (and so the query) after a short pause.
 */
export function useSearchBox(current, update, delay = 350) {
  const [value, setValue] = useState(current || '');
  const debounced = useDebounce(value, delay);
  useEffect(() => {
    if (debounced !== (current || '')) update({ q: debounced });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);
  // Keep the box in step when the URL changes elsewhere (e.g. back button)
  useEffect(() => {
    setValue((v) => (v === debounced && v !== (current || '') ? current || '' : v));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);
  return [value, setValue];
}
