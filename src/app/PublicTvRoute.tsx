import React, { useEffect, useState } from 'react';
import type { TournamentEvent } from '@modules/events/types';
import { CourtQueuePanel } from '@modules/events/domain/queue';
import { getDb, fetchEventByPinFromServer, subscribeEventByPin } from '@infra/firebase';
import { fetchAdminEvents } from '@infra/firebase/adminEvents';
import { Radio } from 'lucide-react';

interface PublicTvRouteProps {
  eventPin: string;
}

const normalizeEventLookup = (value: string) => value
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLocaleLowerCase('pt-BR')
  .replace(/[^a-z0-9]/g, '');

export function PublicTvRoute({ eventPin }: PublicTvRouteProps) {
  const [event, setEvent] = useState<TournamentEvent | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isBoardOpen, setIsBoardOpen] = useState(true);

  useEffect(() => {
    let isMounted = true;
    let unsubscribe: (() => void) | undefined;
    const loadEvent = async () => {
      try {
        const db = getDb();
        if (!db) throw new Error('Não foi possível conectar ao evento.');
        const directEvent = await fetchEventByPinFromServer(db, eventPin);
        let loadedEvent: TournamentEvent | null = directEvent
          ? directEvent as unknown as TournamentEvent
          : null;
        if (!loadedEvent) {
          const candidates = await fetchAdminEvents(db);
          loadedEvent = candidates.find((candidate) => candidate.pin?.trim().toLocaleUpperCase('pt-BR') === eventPin.trim().toLocaleUpperCase('pt-BR')) || null;
          if (!loadedEvent) {
            const nameMatches = candidates.filter((candidate) => normalizeEventLookup(candidate.name || '') === normalizeEventLookup(eventPin));
            if (nameMatches.length === 1) loadedEvent = nameMatches[0];
          }
        }
        if (!loadedEvent) throw new Error(`Evento não encontrado para “${eventPin}”. Confira o PIN/nome ou gere o link pelo botão TV ao vivo do evento.`);
        if (!isMounted) return;
        setEvent(loadedEvent);
        setIsLoading(false);
        unsubscribe = subscribeEventByPin(db, loadedEvent.pin, (updatedEvent) => {
          if (isMounted) setEvent(updatedEvent as TournamentEvent);
        });
      } catch (loadError) {
        if (!isMounted) return;
        setError(loadError instanceof Error ? loadError.message : 'Não foi possível carregar o painel.');
        setIsLoading(false);
      }
    };
    void loadEvent();
    return () => {
      isMounted = false;
      unsubscribe?.();
    };
  }, [eventPin]);

  if (isLoading) return <main className="flex min-h-screen items-center justify-center bg-slate-950 text-sm font-bold text-slate-300">Carregando painel ao vivo...</main>;
  if (error || !event) return <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-center text-sm font-bold text-white">{error || 'Evento indisponível.'}</main>;

  return (
    <main className="min-h-screen bg-slate-950">
      {isBoardOpen ? (
        <CourtQueuePanel
          event={event}
          isReadOnly
          compact
          initialBoardOpen
          boardCloseLabel="Fechar"
          onCloseCourtBoard={() => setIsBoardOpen(false)}
        />
      ) : (
        <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center text-white">
          <Radio size={32} className="text-emerald-400" />
          <h1 className="text-xl font-black">Painel fechado</h1>
          <p className="text-sm text-slate-400">{event.name}</p>
          <button type="button" onClick={() => setIsBoardOpen(true)} className="rounded-xl bg-slate-800 px-5 py-3 text-sm font-black">Abrir painel</button>
        </div>
      )}
    </main>
  );
}
