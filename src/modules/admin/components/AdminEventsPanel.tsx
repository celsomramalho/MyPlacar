import React, { useState, type RefObject } from 'react';
import { Loader2, Plus, Ticket } from 'lucide-react';
import { deduplicateTournamentEntries, type TournamentEntry, type TournamentEvent } from '@modules/events/types';
import { findUsersByPins, getDb } from '@infra/firebase';
import { ensureEventEntriesRegistrationIds, fetchEventByPin, fetchEventEntries, subscribeEventByPin, subscribeEventEntries } from '@infra/firebase/events';
import type { FirebaseAdminSportIcon } from '@infra/firebase/adminIcons';
import { EventDashboardView } from './EventDashboardView';
import { canUseEventAdminAccess, isCoAdminOfEvent, isPrimaryAdminEmail } from '@modules/events/services/eventAdminAccess';
import { AdminEventCard, EventConfigForm } from './events';

interface AdminEventsPanelProps {
  eventList: TournamentEvent[];
  editingEvent: TournamentEvent | null;
  selectedDashboardEvent?: TournamentEvent | null;
  onSelectDashboardEvent?: (event: TournamentEvent | null | ((prev: TournamentEvent | null) => TournamentEvent | null)) => void;
  onBackToTournaments?: () => void;
  isLoadingEvents: boolean;
  isSavingEvent: boolean;
  bannerInputRef: RefObject<HTMLInputElement>;
  activeSports?: FirebaseAdminSportIcon[];
  adminEmail?: string;
  adminPin?: string;
  onCreateEvent: () => void;
  onStartEditEvent?: (event: TournamentEvent) => void;
  onChangeEditingEvent: (event: TournamentEvent | null) => void;
  onSaveEvent: () => void;
  onSaveDashboardEvent?: (event: TournamentEvent) => void;
  onDeleteEvent: (pin: string) => void;
}

export const AdminEventsPanel: React.FC<AdminEventsPanelProps> = ({
  eventList,
  editingEvent,
  selectedDashboardEvent: selectedDashboardEventProp,
  onSelectDashboardEvent,
  onBackToTournaments,
  isLoadingEvents,
  isSavingEvent,
  bannerInputRef,
  activeSports = [],
  adminEmail,
  adminPin,
  onCreateEvent,
  onStartEditEvent,
  onChangeEditingEvent,
  onSaveEvent,
  onSaveDashboardEvent,
  onDeleteEvent,
}) => {
  const [localSelectedDashboardEvent, setLocalSelectedDashboardEvent] = useState<TournamentEvent | null>(null);
  const selectedDashboardEvent = selectedDashboardEventProp !== undefined ? selectedDashboardEventProp : localSelectedDashboardEvent;
  const setSelectedDashboardEvent = (val: TournamentEvent | null | ((prev: TournamentEvent | null) => TournamentEvent | null)) => {
    if (onSelectDashboardEvent) {
      onSelectDashboardEvent(val);
    } else {
      setLocalSelectedDashboardEvent(val);
    }
  };

  const [isLoadingEntries, setIsLoadingEntries] = useState(false);
  const [coAdminNamesByPin, setCoAdminNamesByPin] = useState<Record<string, string>>({});
  const [judgeNamesByPin, setJudgeNamesByPin] = useState<Record<string, string>>({});
  const [initialConfigBlock, setInitialConfigBlock] = useState<string | undefined>(undefined);
  const isPrimaryAdmin = isPrimaryAdminEmail(adminEmail);
  const visibleEventList = isPrimaryAdmin
    ? eventList
    : eventList.filter((event) => canUseEventAdminAccess(event, adminPin));
  const isReadOnlyRegistration = !isPrimaryAdmin;
  const canManageEventAdmins = isPrimaryAdmin;

  // Sync selectedDashboardEvent with updated eventList
  React.useEffect(() => {
    if (selectedDashboardEvent) {
      const updatedInList = eventList.find((e) => e.pin === selectedDashboardEvent.pin);
      if (updatedInList) {
        setSelectedDashboardEvent((prev) =>
          prev
            ? {
                ...updatedInList,
                pairs: prev.pairs ?? updatedInList.pairs,
                matches: prev.matches ?? updatedInList.matches,
                categories: prev.categories ?? updatedInList.categories,
                sponsors: prev.sponsors ?? updatedInList.sponsors,
                entries: prev.entries,
              }
            : null
        );
      }
    }
  }, [eventList]);

  const handleSaveEventAndSyncDashboard = () => {
    if (editingEvent) {
      if (selectedDashboardEvent && selectedDashboardEvent.pin === editingEvent.pin) {
        setSelectedDashboardEvent({
          ...selectedDashboardEvent,
          ...editingEvent,
        });
      }
    }
    onSaveEvent();
  };

  const currentDashboardEvent = selectedDashboardEvent ?? null;

  const handleSelectDashboardEvent = async (event: TournamentEvent) => {
    setIsLoadingEntries(true);
    const freshestEvent = eventList.find((e) => e.pin === event.pin) || event;
    try {
      const db = getDb();
      if (db) {
        const [rawEventDoc, fetchedEntries] = await Promise.all([
          fetchEventByPin(db, event.pin),
          fetchEventEntries(db, event.pin),
        ]);
        const freshEventDoc = rawEventDoc as any;
        const baseEvent: TournamentEvent = {
          ...freshestEvent,
          ...(freshEventDoc ? {
            name: freshEventDoc.name || freshestEvent.name,
            bannerUrl: freshEventDoc.bannerUrl ?? freshestEvent.bannerUrl,
            active: freshEventDoc.active ?? freshestEvent.active,
            pairs: (freshEventDoc.pairs as any) || freshestEvent.pairs || [],
            matches: (freshEventDoc.matches as any) || freshestEvent.matches,
            coAdminPins: freshEventDoc.coAdminPins || freshestEvent.coAdminPins,
            helperPins: freshEventDoc.helperPins || freshestEvent.helperPins,
            judgePins: freshEventDoc.judgePins || freshestEvent.judgePins,
            regulationUrl: freshEventDoc.regulationUrl || freshestEvent.regulationUrl,
            regulationFileName: freshEventDoc.regulationFileName || freshestEvent.regulationFileName,
            information: freshEventDoc.information || freshestEvent.information,
            eventType: (freshEventDoc.eventType as any) || freshestEvent.eventType,
            scoreTarget: freshEventDoc.scoreTarget || freshestEvent.scoreTarget,
            eventStatus: freshEventDoc.eventStatus || freshestEvent.eventStatus,
            paymentType: freshEventDoc.paymentType || freshestEvent.paymentType || 'manual',
            courtsCount: freshEventDoc.courtsCount ?? freshestEvent.courtsCount,
            courtNames: freshEventDoc.courtNames ?? freshestEvent.courtNames,
            queueMatchesPerCourt: freshEventDoc.queueMatchesPerCourt ?? freshestEvent.queueMatchesPerCourt ?? 4,
            interdictedCourts: freshEventDoc.interdictedCourts ?? freshestEvent.interdictedCourts,
            allowUserScoreEntry: freshEventDoc.allowUserScoreEntry ?? freshestEvent.allowUserScoreEntry,
            showRegisteredParticipants: freshEventDoc.showRegisteredParticipants ?? freshestEvent.showRegisteredParticipants,
            teamFormationMode: freshEventDoc.teamFormationMode ?? freshestEvent.teamFormationMode,
            allowUserTeamFormation: freshEventDoc.allowUserTeamFormation ?? freshestEvent.allowUserTeamFormation,
            allowUserPartnerRegistration: freshEventDoc.allowUserPartnerRegistration ?? freshestEvent.allowUserPartnerRegistration,
            startDate: freshEventDoc.startDate ?? freshestEvent.startDate,
            endDate: freshEventDoc.endDate ?? freshestEvent.endDate,
            tournamentStartDate: freshEventDoc.tournamentStartDate ?? freshestEvent.tournamentStartDate,
            tournamentEndDate: freshEventDoc.tournamentEndDate ?? freshestEvent.tournamentEndDate,
            location: freshEventDoc.location ?? freshestEvent.location,
            locationMapUrl: freshEventDoc.locationMapUrl ?? freshestEvent.locationMapUrl,
            groupsPerBracket: freshEventDoc.groupsPerBracket ?? freshestEvent.groupsPerBracket ?? 2,
            categories: (freshEventDoc.categories as any) || freshestEvent.categories || [],
            sponsors: (freshEventDoc.sponsors as any) || freshestEvent.sponsors || [],
          } : {}),
        };
        const entries: TournamentEntry[] = deduplicateTournamentEntries((fetchedEntries || []).map((fe) => ({
          registrationId: fe.registrationId,
          email: fe.email,
          name: fe.name,
          nickname: fe.nickname,
          pin: fe.pin,
          joinedAt: fe.joinedAt,
          gender: fe.gender,
          checkedIn: fe.checkedIn,
          checkInDate: fe.checkInDate,
          checkInDates: fe.checkInDates,
          categoryIds: fe.categoryIds || [],
          phone: fe.phone || '',
          shirtSize: fe.shirtSize || 'M',
          dueAmount: fe.dueAmount,
          paidAmount: fe.paidAmount,
          paymentStatus: fe.paymentStatus,
          payments: fe.payments,
          partnerName: fe.partnerName,
          partnerEmail: fe.partnerEmail,
          partnerPhone: fe.partnerPhone,
          categoryPartners: fe.categoryPartners,
        })));
        setSelectedDashboardEvent({ ...baseEvent, entries });
      } else {
        setSelectedDashboardEvent(freshestEvent);
      }
    } catch {
      setSelectedDashboardEvent(freshestEvent);
    } finally {
      setIsLoadingEntries(false);
    }
  };

  React.useEffect(() => {
    if (!selectedDashboardEvent) return;
    const db = getDb();
    if (!db) return;
    return subscribeEventEntries(db, selectedDashboardEvent.pin, (freshEntries) => {
      void ensureEventEntriesRegistrationIds(db, selectedDashboardEvent.pin, freshEntries).then((withIds) => {
        const entries: TournamentEntry[] = deduplicateTournamentEntries(withIds.map((fe) => ({
          registrationId: fe.registrationId,
          email: fe.email,
          name: fe.name,
          nickname: fe.nickname,
          pin: fe.pin,
          joinedAt: fe.joinedAt,
          gender: fe.gender,
          checkedIn: fe.checkedIn,
          checkInDate: fe.checkInDate,
          categoryIds: fe.categoryIds || [],
          phone: fe.phone || '',
          shirtSize: fe.shirtSize || 'M',
          dueAmount: fe.dueAmount,
          paidAmount: fe.paidAmount,
          paymentStatus: fe.paymentStatus,
          payments: fe.payments,
          partnerName: fe.partnerName,
          partnerEmail: fe.partnerEmail,
          partnerPhone: fe.partnerPhone,
          categoryPartners: fe.categoryPartners,
        })));
        setSelectedDashboardEvent((current) => current ? { ...current, entries } : current);
      });
    });
  }, [selectedDashboardEvent?.pin]);

  // Mantém a aba "Partidas" e a fila administrativa no mesmo placar salvo no evento.
  // A fila atualiza events/{pin}.matches; sem observar o documento raiz, a tela de
  // partidas podia continuar usando a cópia carregada ao abrir o painel.
  React.useEffect(() => {
    const pin = selectedDashboardEvent?.pin;
    if (!pin) return;
    const db = getDb();
    if (!db) return;

    return subscribeEventByPin(db, pin, (freshEvent) => {
      setSelectedDashboardEvent((current) => {
        if (!current || current.pin !== pin) return current;
        const nextMatches = Array.isArray(freshEvent.matches) ? freshEvent.matches : current.matches;
        const nextCourtsCount = freshEvent.courtsCount ?? current.courtsCount;
        const nextCourtNames = Array.isArray(freshEvent.courtNames) ? freshEvent.courtNames : current.courtNames;
        const nextQueueMatchesPerCourt = freshEvent.queueMatchesPerCourt ?? current.queueMatchesPerCourt;
        const nextInterdictedCourts = Array.isArray(freshEvent.interdictedCourts)
          ? freshEvent.interdictedCourts
          : current.interdictedCourts;
        if (
          current.matches === nextMatches &&
          current.courtsCount === nextCourtsCount &&
          current.courtNames === nextCourtNames &&
          current.queueMatchesPerCourt === nextQueueMatchesPerCourt &&
          current.interdictedCourts === nextInterdictedCourts
        ) {
          return current;
        }
        return {
          ...current,
          matches: nextMatches,
          courtsCount: nextCourtsCount,
          courtNames: nextCourtNames,
          queueMatchesPerCourt: nextQueueMatchesPerCourt,
          interdictedCourts: nextInterdictedCourts,
        };
      });
    });
  }, [selectedDashboardEvent?.pin]);

  React.useEffect(() => {
    const pins = editingEvent?.coAdminPins || [];
    if (pins.length === 0) {
      setCoAdminNamesByPin({});
      return;
    }

    const db = getDb();
    if (!db) return;

    findUsersByPins(db, pins)
      .then((usersByPin) => {
        const names: Record<string, string> = {};
        pins.forEach((pin) => {
          const normalizedPin = pin.toUpperCase().trim();
          names[normalizedPin] = usersByPin.get(normalizedPin)?.nickname || 'Administrador';
        });
        setCoAdminNamesByPin(names);
      })
      .catch(() => setCoAdminNamesByPin({}));
  }, [editingEvent?.coAdminPins]);

  React.useEffect(() => {
    const pins = editingEvent?.judgePins || [];
    if (pins.length === 0) {
      setJudgeNamesByPin({});
      return;
    }

    const db = getDb();
    if (!db) return;

    findUsersByPins(db, pins)
      .then((usersByPin) => {
        const names: Record<string, string> = {};
        pins.forEach((pin) => {
          const normalizedPin = pin.toUpperCase().trim();
          names[normalizedPin] = usersByPin.get(normalizedPin)?.nickname || 'Juiz';
        });
        setJudgeNamesByPin(names);
      })
      .catch(() => setJudgeNamesByPin({}));
  }, [editingEvent?.judgePins]);

  const handleUpdateDashboardEvent = (updated: TournamentEvent) => {
    setSelectedDashboardEvent(updated);
    if (onSaveDashboardEvent) {
      onSaveDashboardEvent(updated);
    }
  };

  // 1. TELA DE CONFIGURAÇÃO / EDIÇÃO DO EVENTO
  if (editingEvent) {
    return (
      <EventConfigForm
        editingEvent={editingEvent}
        isReadOnlyRegistration={isReadOnlyRegistration}
        canManageEventAdmins={canManageEventAdmins}
        canManageEventHelpers={isPrimaryAdmin || isCoAdminOfEvent(editingEvent, adminPin)}
        canRestoreEventBackup={isPrimaryAdmin}
        isSavingEvent={isSavingEvent}
        bannerInputRef={bannerInputRef}
        coAdminNamesByPin={coAdminNamesByPin}
        judgeNamesByPin={judgeNamesByPin}
        adminEmail={adminEmail}
        adminPin={adminPin}
        initialBlock={initialConfigBlock}
        activeSports={activeSports}
        onChangeEditingEvent={onChangeEditingEvent}
        onSaveEvent={handleSaveEventAndSyncDashboard}
        onUpdateEvent={handleUpdateDashboardEvent}
        onClose={() => {
          setInitialConfigBlock(undefined);
          onChangeEditingEvent(null);
        }}
      />
    );
  }

  // 2. DASHBOARD DO EVENTO
  if (currentDashboardEvent) {
    return (
      <EventDashboardView
        event={currentDashboardEvent}
        activeSports={activeSports}
        onBackToEvents={() => {
          setSelectedDashboardEvent(null);
          if (!isPrimaryAdmin && onBackToTournaments) {
            onBackToTournaments();
          }
        }}
        onEditEventConfig={(blockKey) => {
          setInitialConfigBlock(blockKey);
          if (onStartEditEvent) {
            onStartEditEvent(currentDashboardEvent);
          } else {
            onChangeEditingEvent(currentDashboardEvent);
          }
        }}
        onUpdateEvent={handleUpdateDashboardEvent}
        adminEmail={adminEmail}
        adminPin={adminPin}
      />
    );
  }

  // 3. LISTA DE EVENTOS DO PAINEL ADMIN
  return (
    <div className="space-y-6 animate-in fade-in">
      <section className="bg-white p-6 rounded-[2.5rem] shadow-sm border border-white space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-amber-100 text-amber-600 rounded-xl flex items-center justify-center">
              <Ticket size={22} />
            </div>
            <h3 className="font-black text-black tracking-tight leading-none">Gestão de eventos</h3>
          </div>
          {isPrimaryAdmin && <button
            onClick={() => {
              setSelectedDashboardEvent(null);
              onCreateEvent();
            }}
            className="p-2 bg-amber-500 text-white rounded-xl active:scale-90 shadow-sm cursor-pointer"
          >
            <Plus size={20} />
          </button>}
        </div>

        {/* Lista de Eventos */}
        <div className="space-y-2.5">
          {isLoadingEvents || isLoadingEntries ? (
            <div className="py-12 flex flex-col items-center gap-3 text-slate-300">
              <Loader2 className="animate-spin" size={32} />
              <span className="text-xs font-bold tracking-tight">
                {isLoadingEntries ? 'Carregando inscrições...' : 'Carregando eventos...'}
              </span>
            </div>
          ) : visibleEventList.length === 0 ? (
            <div className="bg-slate-50 rounded-3xl p-10 text-center border-2 border-dashed border-slate-200">
              <p className="text-slate-400 font-bold text-sm">Nenhum evento criado ainda.</p>
            </div>
          ) : (
            visibleEventList.map((event) => (
              <AdminEventCard
                key={event.pin}
                event={event}
                onSelect={handleSelectDashboardEvent}
                onDelete={isPrimaryAdmin ? onDeleteEvent : undefined}
              />
            ))
          )}
        </div>
      </section>
    </div>
  );
};
