import { useCallback, useRef, useState } from 'react';
import { formatTotal, type Category, type EventDef, type Sex } from '@auga/shared';
import { api } from './api.ts';
import type { Heat } from './types.ts';

export type EnvioTipo = 'tiempo' | 'NP' | 'DQ';

export interface EnvioView {
  id: number;
  heatId: number;
  estaxe: number;
  tipo: EnvioTipo;
  tiempoLeidoCs: number | null;
  confianza: number | null;
  tiempoConfirmadoCs: number | null;
  motivoDq: string;
  fotoPath: string | null;
  estado: 'pendiente' | 'validado' | 'rechazado';
}

export interface PanelLane {
  estaxe: number;
  deviceConnected: boolean;
  lastSeenAt: string | null;
  status: 'vacio' | 'esperando' | 'pendiente' | 'validado';
  swimmer: {
    entryId: number;
    swimmerId: number;
    name: string;
    sex: Sex;
    category: Category;
    birthDate: string | null;
    insitu: boolean;
    insituConfirmed: boolean;
  } | null;
  envio: EnvioView | null;
}

export interface PanelData {
  state: { eventId: number | null; heatId: number | null; updatedAt: string | null };
  events: EventDef[];
  heats: Heat[];
  event: EventDef | null;
  heat: Heat | null;
  lanes: PanelLane[];
  canApprove: boolean;
}

export interface Correction {
  tipo: EnvioTipo;
  tiempo?: string;
  motivoDq: string;
}

export interface InSituDraft {
  name: string;
  sex: Sex;
  birthYear: string;
}

export const STATUS_TEXT: Record<PanelLane['status'], string> = {
  vacio: 'Baleiro',
  esperando: 'Esperando',
  pendiente: 'Pendente',
  validado: 'Validado',
};

export const photoUrl = (fotoPath: string) => `/api/secretary/crono/photos/${fotoPath}`;

/** Texto do resultado confirmado dunha estaxe (tempo, NP ou DQ con motivo). */
export function confirmedText(envio: EnvioView | null): string | null {
  if (!envio || envio.estado === 'rechazado') return null;
  if (envio.tipo === 'tiempo')
    return envio.tiempoConfirmadoCs != null ? formatTotal(envio.tiempoConfirmadoCs) : null;
  return envio.tipo === 'DQ' && envio.motivoDq ? `DQ (${envio.motivoDq})` : envio.tipo;
}

/**
 * Accións do secretario sobre a serie en curso. Cada acción devolve `true` se saíu ben; os erros e
 * as mensaxes de confirmación quedan en `error` / `msg` para amosalos onde se chame.
 */
export function useLaneActions(heatId: number | null, reload: () => void) {
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const run = useCallback(
    async (fn: () => Promise<unknown>, okMsg: string) => {
      setError('');
      try {
        await fn();
        setMsg(okMsg);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setMsg(''), 3000);
        reload();
        return true;
      } catch (e) {
        setError((e as Error).message);
        return false;
      }
    },
    [reload],
  );

  const lane = (estaxe: number, action: string, json?: unknown) =>
    api(`/api/secretary/live/heats/${heatId}/lanes/${estaxe}/${action}`, { method: 'POST', json });

  return {
    error,
    msg,
    setError,
    run,
    accept: (estaxe: number) => run(() => lane(estaxe, 'accept'), `Estaxe ${estaxe} aceptada`),
    reject: (estaxe: number) =>
      run(() => lane(estaxe, 'reject'), `Estaxe ${estaxe} rexeitada (volve a esperando)`),
    unlock: (estaxe: number) => run(() => lane(estaxe, 'unlock'), `Estaxe ${estaxe} desbloqueada`),
    correct: (estaxe: number, c: Correction) =>
      run(
        () =>
          lane(estaxe, 'correct', {
            tipo: c.tipo,
            tiempo: c.tipo === 'tiempo' ? c.tiempo?.trim() : undefined,
            motivoDq: c.tipo === 'DQ' ? c.motivoDq : '',
          }),
        `Estaxe ${estaxe} corrixida e validada`,
      ),
    confirmInsitu: (estaxe: number, d: InSituDraft) =>
      run(
        () => lane(estaxe, 'confirm-insitu', { name: d.name, sex: d.sex, birthYear: Number(d.birthYear) }),
        `Nadador in situ da estaxe ${estaxe} confirmado`,
      ),
    approve: () =>
      run(
        () => api(`/api/secretary/live/heats/${heatId}/approve`, { method: 'POST' }),
        'Serie aprobada e avanzada á seguinte',
      ),
    forceAdvance: () =>
      run(
        () => api(`/api/secretary/live/heats/${heatId}/force-advance`, { method: 'POST' }),
        'Avance forzado á seguinte serie',
      ),
  };
}

export type LaneActions = ReturnType<typeof useLaneActions>;
