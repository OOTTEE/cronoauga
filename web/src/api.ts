import { useCallback, useEffect, useState } from 'react';

/** Evento que a app escoita para volver á pantalla de login cando a sesión caduca. */
export const UNAUTHORIZED = 'cronoauga:unauthorized';

export async function api<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(url, {
    ...rest,
    ...(json !== undefined && {
      body: JSON.stringify(json),
      headers: { 'Content-Type': 'application/json' },
    }),
  });
  if (res.status === 401 && !url.startsWith('/api/auth/') && !url.startsWith('/api/crono/'))
    window.dispatchEvent(new Event(UNAUTHORIZED));
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? res.statusText);
  return res.json();
}

/** Carga datos da API; `reload` volve pedilos. */
export function useApi<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    if (!url) return;
    api<T>(url).then(setData, (e: Error) => setError(e.message));
  }, [url]);
  useEffect(reload, [reload]);
  return { data, error, reload, setData };
}

/** Recarga cando o servidor avisa de cambios (SSE). */
export function useLive(onChange: () => void) {
  useEffect(() => {
    const es = new EventSource('/api/stream');
    es.onmessage = () => onChange();
    return () => es.close();
  }, [onChange]);
}
