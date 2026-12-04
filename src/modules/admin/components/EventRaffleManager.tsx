import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, CircleAlert, Dices, Edit2, Eye, Gift, Plus, RotateCcw, Trash2, UsersRound, X } from 'lucide-react';
import type { EventRaffle, EventRaffleDraw, EventRafflePrize, TournamentEntry, TournamentEvent } from '@modules/events/types';
import { entryHasFinishedMatchOnDate, getTodayDateStr } from '@modules/events/services/eventRegistrationPeriod';
import { compressImageToDataUrl } from '@shared/utils/imageResize';
import { MarsIcon, VenusIcon } from '@shared/components/GenderIcons';
import { SteppedNumberInput } from '@shared/components/SteppedNumberInput';

interface Props {
  event: TournamentEvent;
  onUpdateEvent: (event: TournamentEvent) => void;
  isReadOnly: boolean;
  canManagePrizes: boolean;
  canOperateDraw: boolean;
  isPrimaryAdmin: boolean;
}

type RaffleGroupStatus = 'draft' | 'active' | 'completed';
type RaffleGroupState = NonNullable<EventRaffle['groupStates']>[string];

const makeId = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const normalize = (value?: string) => (value || '').trim().toLowerCase();
const randomIndex = (length: number) => {
  if (!length) return -1;
  if (globalThis.crypto?.getRandomValues) {
    const range = 0x1_0000_0000;
    const limit = range - (range % length);
    const value = new Uint32Array(1);
    do { globalThis.crypto.getRandomValues(value); } while (value[0] >= limit);
    return value[0] % length;
  }
  return Math.floor(Math.random() * length);
};

const formatDate = (date: string) => {
  if (!date) return 'Data não definida';
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day, 12).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
};

const dateFromTimestamp = (timestamp?: number) => {
  if (!timestamp) return undefined;
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(timestamp));
  const get = (type: string) => parts.find((part) => part.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
};

const RaffleLog: React.FC<{ draws: EventRaffleDraw[]; prizes: EventRafflePrize[]; getDrawDate: (draw: EventRaffleDraw) => string }> = ({ draws, prizes, getDrawDate }) => (
  <div className="space-y-2">
    <h4 className="text-xs font-black text-slate-700">Histórico do sorteio</h4>
    {draws.length === 0 ? <p className="text-xs text-slate-400">Os resultados aparecerão aqui.</p> : [...draws].reverse().map((draw) => (
      <div key={draw.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-white p-3">
        {prizes.find((prize) => prize.id === draw.prizeId)?.imageUrl
          ? <img src={prizes.find((prize) => prize.id === draw.prizeId)?.imageUrl} alt="" className="h-11 w-11 shrink-0 rounded-lg border border-slate-100 bg-slate-50 object-cover" />
          : <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-500"><Gift size={18} /></span>}
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-black text-slate-800">{draw.prizeName}</p>
          <p className="truncate text-xs font-bold text-slate-700">{draw.winnerName}</p>
          <p className="text-[10px] font-bold text-slate-400">{formatDate(getDrawDate(draw))} · rodada {draw.order} · {new Date(draw.drawnAt).toLocaleString('pt-BR')}</p>
          {draw.annulmentReason && <p className="text-[10px] font-bold text-rose-600">Anulado: {draw.annulmentReason}</p>}
        </div>
        <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-black ${draw.status === 'confirmed' ? 'bg-emerald-100 text-emerald-700' : draw.status === 'annulled' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'}`}>
          {draw.status === 'confirmed' ? 'Confirmado' : draw.status === 'annulled' ? 'Anulado' : 'Revelado'}
        </span>
      </div>
    ))}
  </div>
);

export const EventRaffleManager: React.FC<Props> = ({ event, onUpdateEvent, isReadOnly, canManagePrizes, canOperateDraw, isPrimaryAdmin }) => {
  const today = getTodayDateStr();
  const raffle: EventRaffle = event.raffle || { status: 'draft', prizes: [], draws: [] };
  const settings = event.raffleSettings || { scope: 'day', requirePresence: true, winnerLimit: 'event' as const };
  const fallbackDate = event.tournamentStartDate || dateFromTimestamp(raffle.startedAt || raffle.completedAt) || today;
  const [editingPrize, setEditingPrize] = useState<EventRafflePrize | null>(null);
  const [isNewPrize, setIsNewPrize] = useState(false);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [eligibleListDate, setEligibleListDate] = useState<string | null>(null);
  const [isCompressingImage, setIsCompressingImage] = useState(false);
  const [revealingDrawId, setRevealingDrawId] = useState<string | null>(null);
  const [rollingNameIndex, setRollingNameIndex] = useState(0);
  const prizeImageInputRef = useRef<HTMLInputElement>(null);

  const getPrizeDate = (prize: EventRafflePrize) => prize.drawDate || fallbackDate;
  const prizeById = new Map(raffle.prizes.map((prize) => [prize.id, prize]));
  const getDrawDate = (draw: EventRaffleDraw) => draw.drawDate || getPrizeDate(prizeById.get(draw.prizeId) || { id: draw.prizeId, name: draw.prizeName, quantity: 1 });
  const dates = useMemo(() => [...new Set([
    ...raffle.prizes.map((prize) => prize.drawDate || fallbackDate),
    ...Object.keys(raffle.groupStates || {}),
    ...raffle.draws.map((draw) => draw.drawDate || raffle.prizes.find((prize) => prize.id === draw.prizeId)?.drawDate || fallbackDate),
  ])].sort(), [raffle.prizes, raffle.groupStates, raffle.draws, fallbackDate]);
  const groups = useMemo(() => dates.map((date) => ({
    date,
    prizes: raffle.prizes.filter((prize) => (prize.drawDate || fallbackDate) === date),
    draws: raffle.draws.filter((draw) => (draw.drawDate || raffle.prizes.find((prize) => prize.id === draw.prizeId)?.drawDate || fallbackDate) === date),
  })), [dates, raffle.prizes, raffle.draws, fallbackDate]);

  const getGroupStatus = (date: string): RaffleGroupStatus => {
    const saved = raffle.groupStates?.[date];
    if (saved) return saved.status;
    const hasLegacyPrizes = raffle.prizes.some((prize) => !prize.drawDate && date === fallbackDate);
    return hasLegacyPrizes ? raffle.status : 'draft';
  };
  const getGroupState = (date: string): RaffleGroupState => raffle.groupStates?.[date] || {
    status: getGroupStatus(date),
    ...(date === fallbackDate && { startedAt: raffle.startedAt, completedAt: raffle.completedAt }),
  };

  const deriveOverallStatus = (groupStates: Record<string, RaffleGroupState>, nextPrizes: EventRafflePrize[], nextDraws: EventRaffleDraw[]): RaffleGroupStatus => {
    const dateSet = new Set([
      ...nextPrizes.map((prize) => prize.drawDate || fallbackDate),
      ...Object.keys(groupStates),
      ...nextDraws.map((draw) => draw.drawDate || nextPrizes.find((prize) => prize.id === draw.prizeId)?.drawDate || fallbackDate),
    ]);
    const statuses = [...dateSet].map((date) => groupStates[date]?.status || (nextPrizes.some((prize) => !prize.drawDate && date === fallbackDate) ? raffle.status : 'draft'));
    if (statuses.length > 0 && statuses.every((status) => status === 'completed')) return 'completed';
    if (statuses.some((status) => status === 'active' || status === 'completed')) return 'active';
    return 'draft';
  };
  const saveRaffle = (next: Partial<EventRaffle>) => {
    const prizes = next.prizes ?? raffle.prizes;
    const draws = next.draws ?? raffle.draws;
    const groupStates = next.groupStates ?? raffle.groupStates ?? {};
    const status = deriveOverallStatus(groupStates, prizes, draws);
    onUpdateEvent({ ...event, raffle: {
      ...raffle,
      ...next,
      status,
      prizes,
      draws,
      groupStates,
      ...(status === 'completed' ? { completedAt: Date.now() } : {}),
    } });
  };

  const eligibleEntriesForDate = (date: string) => (event.entries || []).filter((entry) => {
    if (entry.disabled || !(entry.pin || entry.email || entry.registrationId)) return false;
    const entryDates = [...(entry.checkInDates || []), ...(entry.checkInDate ? [entry.checkInDate] : [])];
    if (settings.scope === 'day') {
      return entry.checkInDate === date || entry.checkInDates?.includes(date) ||
        (entry.checkedIn && !entry.checkInDate && !entry.checkInDates?.length && date === today) ||
        entryHasFinishedMatchOnDate(entry, event.matches, undefined, date);
    }
    const isInEventPeriod = (checkedDate: string) =>
      (!event.tournamentStartDate || checkedDate >= event.tournamentStartDate) &&
      (!event.tournamentEndDate || checkedDate <= event.tournamentEndDate);
    return entryDates.some(isInEventPeriod) || (entry.checkedIn && entryDates.length === 0);
  });
  const confirmedDraws = raffle.draws.filter((draw) => draw.status === 'confirmed');
  const getRemainingEntries = (date: string) => eligibleEntriesForDate(date).filter((entry) => !confirmedDraws.some((draw) => {
    const sameEntry = (normalize(entry.pin) && normalize(entry.pin) === normalize(draw.entryPin)) ||
      (normalize(entry.email) && normalize(entry.email) === normalize(draw.entryEmail)) ||
      (entry.registrationId !== undefined && draw.registrationId !== undefined && entry.registrationId === draw.registrationId);
    return sameEntry && (settings.winnerLimit !== 'day' || getDrawDate(draw) === date);
  }));
  const getEligibleForPrize = (date: string, prize: EventRafflePrize) => getRemainingEntries(date).filter((entry) =>
    !prize.gender || prize.gender === 'both' || entry.gender === prize.gender
  );
  const getPrizeConfirmedCount = (prize: EventRafflePrize) => raffle.draws.filter((draw) => draw.prizeId === prize.id && draw.status === 'confirmed').length;
  const getPrizeUnawardedCount = (prize: EventRafflePrize) => prize.closedSlots || 0;
  const getPrizeCompletedCount = (prize: EventRafflePrize) => getPrizeConfirmedCount(prize) + getPrizeUnawardedCount(prize);
  const getCurrentPrize = (date: string) => raffle.prizes.find((prize) => getPrizeDate(prize) === date && getPrizeCompletedCount(prize) < prize.quantity);
  const getPendingDraw = (date: string) => [...raffle.draws].reverse().find((draw) => draw.status === 'pending' && getDrawDate(draw) === date);
  const revealingDraw = revealingDrawId ? raffle.draws.find((draw) => draw.id === revealingDrawId && draw.status === 'pending') : undefined;
  const revealingPrize = revealingDraw ? prizeById.get(revealingDraw.prizeId) : undefined;
  const rollingNames = revealingDraw && revealingPrize
    ? getEligibleForPrize(getDrawDate(revealingDraw), revealingPrize)
      .filter((entry) => !(
        (normalize(entry.pin) && normalize(entry.pin) === normalize(revealingDraw.entryPin)) ||
        (normalize(entry.email) && normalize(entry.email) === normalize(revealingDraw.entryEmail)) ||
        (entry.registrationId !== undefined && entry.registrationId === revealingDraw.registrationId)
      ))
      .map((entry) => entry.nickname || entry.name)
    : [];

  useEffect(() => {
    if (!revealingDrawId || !revealingDraw) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setRevealingDrawId(null);
      return;
    }
    let elapsed = 0;
    let timeoutId: ReturnType<typeof setTimeout>;
    const tick = () => {
      if (elapsed >= 1500) {
        setRevealingDrawId(null);
        return;
      }
      setRollingNameIndex((index) => (index + 1) % Math.max(1, rollingNames.length));
      const progress = elapsed / 1500;
      const delay = 45 + Math.round(progress ** 3 * 175);
      elapsed += delay;
      timeoutId = setTimeout(tick, delay);
    };
    timeoutId = setTimeout(tick, 45);
    return () => clearTimeout(timeoutId);
  }, [revealingDrawId, revealingDraw?.id, rollingNames.length]);
  const getGroupConfirmedCount = (date: string) => groups.find((group) => group.date === date)?.draws.filter((draw) => draw.status === 'confirmed').length || 0;
  const totalPrizeCount = raffle.prizes.length;
  const totalRounds = raffle.prizes.reduce((sum, prize) => sum + Math.max(0, prize.quantity), 0);
  const totalConfirmed = confirmedDraws.length;
  const patchGroupState = (date: string, update: Partial<RaffleGroupState>) => {
    const current = getGroupState(date);
    saveRaffle({ groupStates: { ...(raffle.groupStates || {}), [date]: { ...current, ...update } } });
  };

  const getDefaultPrizeDate = () => {
    if (today >= (event.tournamentStartDate || today) && today <= (event.tournamentEndDate || today)) return today;
    return event.tournamentStartDate || event.tournamentEndDate || today;
  };
  const openNewPrize = (date = getDefaultPrizeDate()) => {
    setEditingPrize({ id: makeId(), name: '', quantity: 1, gender: 'both', drawDate: date });
    setIsNewPrize(true);
  };
  const addPrize = () => {
    if (isReadOnly || !canManagePrizes) return;
    openNewPrize();
  };

  const resetRaffle = () => {
    if (!isPrimaryAdmin || isReadOnly) return;
    if (!window.confirm('Zerar o sorteio deste evento? Todos os brindes, resultados, grupos e histórico serão removidos. As configurações de elegibilidade serão mantidas.')) return;
    onUpdateEvent({ ...event, raffle: { status: 'draft', prizes: [], draws: [], groupStates: {} } });
  };

  const startGroup = (date: string) => {
    if (!canOperateDraw || isReadOnly) return;
    const groupPrizes = raffle.prizes.filter((prize) => getPrizeDate(prize) === date);
    if (!groupPrizes.length) return;
    const available = getRemainingEntries(date);
    if (!available.length) return;
    const maleSlots = groupPrizes.filter((prize) => prize.gender === 'M').reduce((sum, prize) => sum + prize.quantity, 0);
    const femaleSlots = groupPrizes.filter((prize) => prize.gender === 'F').reduce((sum, prize) => sum + prize.quantity, 0);
    const bothSlots = groupPrizes.filter((prize) => !prize.gender || prize.gender === 'both').reduce((sum, prize) => sum + prize.quantity, 0);
    const maleCount = available.filter((entry) => entry.gender === 'M').length;
    const femaleCount = available.filter((entry) => entry.gender === 'F').length;
    const insufficient = maleSlots > maleCount || femaleSlots > femaleCount || bothSlots > available.length - maleSlots - femaleSlots;
    const message = insufficient
      ? `A quantidade de participantes elegíveis para ${formatDate(date)} pode não cobrir todas as vagas. Algumas rodadas poderão ficar sem ganhador. Iniciar mesmo assim?`
      : `${available.length} participantes elegíveis · ${groupPrizes.length} brindes · ${groupPrizes.reduce((sum, prize) => sum + prize.quantity, 0)} rodadas em ${formatDate(date)}. Iniciar?`;
    if (!window.confirm(message)) return;
    const now = Date.now();
    const state = getGroupState(date);
    patchGroupState(date, { status: 'active', startedAt: state.startedAt || now, completedAt: undefined });
  };

  const drawWinner = (date: string) => {
    if (!canOperateDraw || isReadOnly) return;
    const prize = getCurrentPrize(date);
    const pending = getPendingDraw(date);
    if (!prize || pending) return;
    const candidates = getEligibleForPrize(date, prize);
    if (!candidates.length) return;
    const winner = candidates[randomIndex(candidates.length)];
    const groupDraws = raffle.draws.filter((draw) => getDrawDate(draw) === date);
    const draw: EventRaffleDraw = {
      id: makeId(), prizeId: prize.id, prizeName: prize.name, drawDate: date,
      order: groupDraws.length + 1, entryPin: winner.pin || '', entryEmail: winner.email || '',
      registrationId: winner.registrationId, winnerName: winner.nickname || winner.name,
      drawnAt: Date.now(), status: 'pending',
    };
    saveRaffle({ draws: [...raffle.draws, draw] });
    setRollingNameIndex(0);
    setRevealingDrawId(draw.id);
  };

  const resolveDraw = (date: string, status: 'confirmed' | 'annulled', reason?: string) => {
    if (!canOperateDraw || isReadOnly) return;
    const pending = getPendingDraw(date);
    if (!pending) return;
    saveRaffle({ draws: raffle.draws.map((draw) => draw.id === pending.id
      ? { ...draw, status, isPresent: status === 'confirmed' && settings.requirePresence ? true : undefined, resolvedAt: Date.now(), annulmentReason: reason }
      : draw) });
  };

  const finishGroup = (date: string) => {
    if (!canOperateDraw || isReadOnly) return;
    const groupPrizes = raffle.prizes.filter((prize) => getPrizeDate(prize) === date);
    const confirmed = getGroupConfirmedCount(date);
    const rounds = groupPrizes.reduce((sum, prize) => sum + prize.quantity, 0);
    const pending = getPendingDraw(date);
    const unawarded = Math.max(0, rounds - confirmed);
    if (!window.confirm(`Concluir os sorteios de ${formatDate(date)}? ${unawarded} vaga(s) restante(s) serão encerradas sem ganhador${pending ? '; a revelação pendente será anulada' : ''}.`)) return;
    let draws = raffle.draws;
    if (pending) draws = draws.map((draw) => draw.id === pending.id
      ? { ...draw, status: 'annulled', resolvedAt: Date.now(), annulmentReason: 'Grupo de data concluído sem confirmar a revelação' }
      : draw);
    const groupStates = { ...(raffle.groupStates || {}), [date]: { ...getGroupState(date), status: 'completed' as const, completedAt: Date.now() } };
    const prizes = raffle.prizes.map((prize) => {
      if (getPrizeDate(prize) !== date) return prize;
      const remaining = Math.max(0, prize.quantity - getPrizeConfirmedCount(prize) - getPrizeUnawardedCount(prize));
      return remaining ? { ...prize, closedSlots: (prize.closedSlots || 0) + remaining } : prize;
    });
    saveRaffle({ draws, prizes, groupStates });
  };

  const movePrize = (date: string, prizeId: string, direction: -1 | 1) => {
    const indices = raffle.prizes.map((prize, index) => getPrizeDate(prize) === date ? index : -1).filter((index) => index >= 0);
    const index = raffle.prizes.findIndex((prize) => prize.id === prizeId);
    const withinGroupIndex = indices.indexOf(index);
    const targetIndex = indices[withinGroupIndex + direction];
    if (withinGroupIndex < 0 || targetIndex === undefined) return;
    const prizes = [...raffle.prizes];
    [prizes[index], prizes[targetIndex]] = [prizes[targetIndex], prizes[index]];
    saveRaffle({ prizes });
  };

  const savePrize = () => {
    if (!canManagePrizes || isReadOnly) return;
    if (!editingPrize?.name.trim() || !editingPrize.drawDate) return;
    const cleanedPrize: EventRafflePrize = { ...editingPrize, name: editingPrize.name.trim(), quantity: Math.max(1, Math.floor(editingPrize.quantity || 1)) };
    if (isNewPrize) {
      const prizeDate = cleanedPrize.drawDate;
      if (!prizeDate) return;
      const targetStatus = getGroupStatus(prizeDate);
      if (targetStatus === 'completed' && !window.confirm(`O grupo de ${formatDate(prizeDate)} já foi concluído. Adicionar o brinde e reabrir esse grupo, preservando o histórico?`)) return;
      const groupStates = { ...(raffle.groupStates || {}) };
      if (targetStatus === 'completed') groupStates[prizeDate] = { ...getGroupState(prizeDate), status: 'active', reopenedAt: Date.now() };
      saveRaffle({ prizes: [...raffle.prizes, cleanedPrize], groupStates });
    } else {
      saveRaffle({ prizes: raffle.prizes.map((prize) => prize.id === cleanedPrize.id ? cleanedPrize : prize) });
    }
    setEditingPrize(null);
    setIsNewPrize(false);
  };

  const loadPrizeImage = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      window.alert('Selecione um arquivo de imagem.');
      return;
    }
    setIsCompressingImage(true);
    try {
      const imageUrl = await compressImageToDataUrl(file, { maxWidth: 480, maxHeight: 480, quality: 0.72, format: 'image/jpeg' });
      setEditingPrize((current) => current ? { ...current, imageUrl } : current);
    } catch {
      window.alert('Não foi possível carregar essa imagem. Tente outro arquivo.');
    } finally {
      setIsCompressingImage(false);
      if (prizeImageInputRef.current) prizeImageInputRef.current.value = '';
    }
  };

  const genderAvailability = (date: string, gender: EventRafflePrize['gender']) => getRemainingEntries(date).filter((entry) => !gender || gender === 'both' || entry.gender === gender).length;
  const eligibleListGroup = eligibleListDate ? groups.find((group) => group.date === eligibleListDate) : undefined;
  const eligibleListPrize = eligibleListGroup ? getCurrentPrize(eligibleListGroup.date) : undefined;
  const eligibleListEntries = eligibleListGroup && eligibleListPrize
    ? [...getEligibleForPrize(eligibleListGroup.date, eligibleListPrize)].sort((a, b) =>
      (a.nickname || a.name || '').localeCompare(b.nickname || b.name || '', 'pt-BR', { sensitivity: 'base' }) ||
      (a.registrationId || 0) - (b.registrationId || 0)
    )
    : [];
  const overallStatus = deriveOverallStatus(raffle.groupStates || {}, raffle.prizes, raffle.draws);
  const settingsLabel = `${settings.scope === 'event' ? 'check-in em qualquer dia do evento' : 'check-in na data do grupo'} · ${settings.requirePresence ? 'presença exigida' : 'presença não exigida'} · ${settings.winnerLimit === 'day' ? 'um brinde por dia' : 'um brinde no evento inteiro'}`;

  return (
    <section className="space-y-5 rounded-3xl border border-slate-100 bg-white p-5 shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-100 text-amber-600"><Gift size={22} /></span>
          <div><h2 className="text-lg font-black text-slate-800">Sorteios do evento</h2><p className="text-xs font-bold text-slate-400">{event.entries?.filter((entry) => !entry.disabled).length || 0} inscritos · {totalPrizeCount} brindes · {totalRounds} rodadas · {groups.length} data(s)</p></div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isPrimaryAdmin && !isReadOnly && (raffle.prizes.length > 0 || raffle.draws.length > 0) && <button type="button" onClick={resetRaffle} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 text-xs font-black text-rose-700"><RotateCcw size={15} /> Zerar sorteio</button>}
          {canManagePrizes && !isReadOnly && <button type="button" onClick={addPrize} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-slate-800 px-4 text-xs font-black text-white"><Plus size={15} /> Adicionar brinde</button>}
        </div>
      </header>

      <div className="rounded-2xl bg-slate-50 p-4 text-xs font-bold text-slate-600">{settingsLabel}</div>

      {groups.length === 0 && <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center">
        <Gift className="mx-auto mb-2 text-amber-500" size={24} />
        <p className="text-sm font-black text-slate-700">Nenhum brinde cadastrado</p>
        <p className="mt-1 text-xs font-bold text-slate-400">Adicione brindes e distribua-os nas datas do evento.</p>
      </div>}

      {groups.map((group) => {
        const date = group.date;
        const status = getGroupStatus(date);
        const state = getGroupState(date);
        const pending = getPendingDraw(date);
        const currentPrize = getCurrentPrize(date);
        const remaining = currentPrize ? getEligibleForPrize(date, currentPrize) : [];
        const baseEligible = getRemainingEntries(date);
        const rounds = group.prizes.reduce((sum, prize) => sum + prize.quantity, 0);
        const confirmed = group.draws.filter((draw) => draw.status === 'confirmed').length;
        const groupPendingPrize = pending ? prizeById.get(pending.prizeId) : undefined;
        const pendingEligible = pending && groupPendingPrize ? getEligibleForPrize(date, groupPendingPrize) : [];
        return (
          <section key={date} className="space-y-4 rounded-3xl border border-slate-200 bg-white p-4 sm:p-5">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-black capitalize text-slate-800">{formatDate(date)}</h3>
                <p className="mt-1 text-[10px] font-bold text-slate-400">{group.prizes.length} brinde(s) · {rounds} rodada(s) · {baseEligible.length} participante(s) elegíveis</p>
              </div>
              <div className="flex items-center gap-2">
                <span className={`rounded-full px-3 py-1.5 text-[10px] font-black ${status === 'completed' ? 'bg-emerald-100 text-emerald-700' : status === 'active' ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-600'}`}>{status === 'completed' ? 'Concluído' : status === 'active' ? 'Em andamento' : 'Pronto'}</span>
                {canManagePrizes && !isReadOnly && <button type="button" onClick={() => openNewPrize(date)} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 text-[10px] font-black text-amber-700"><Plus size={14} /> Brinde nesta data</button>}
              </div>
            </header>

            {group.prizes.length > 0 && <div className="space-y-2">{group.prizes.map((prize, index) => {
              const confirmedForPrize = getPrizeConfirmedCount(prize);
              const unawardedForPrize = getPrizeUnawardedCount(prize);
              const prizeCandidateCount = genderAvailability(date, prize.gender);
              const mayEdit = canManagePrizes && !isReadOnly && status === 'draft';
              const sameDatePrizes = group.prizes;
              return <div key={prize.id} className="flex items-center gap-3 rounded-xl border border-slate-100 p-3">
                {prize.imageUrl ? <button type="button" onClick={() => setImagePreview(prize.imageUrl!)} aria-label={`Ver imagem de ${prize.name}`}><img src={prize.imageUrl} alt="" className="h-10 w-10 rounded-lg object-cover" /></button> : <Gift size={18} className="shrink-0 text-amber-500" />}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-black text-slate-700">{index + 1}. {prize.name}</p>
                  <p className="text-[10px] font-bold text-slate-400">{prize.quantity} ganhador(es) · {prize.gender === 'M' ? 'Masculino' : prize.gender === 'F' ? 'Feminino' : 'Ambos'} · {prizeCandidateCount} elegíveis{confirmedForPrize > 0 ? ` · ${confirmedForPrize} confirmado(s)` : ''}{unawardedForPrize > 0 ? ` · ${unawardedForPrize} sem ganhador` : ''}</p>
                </div>
                {mayEdit && <div className="flex shrink-0 items-center">
                  <button type="button" disabled={index === 0} onClick={() => movePrize(date, prize.id, -1)} aria-label={`Mover ${prize.name} para cima`} className="rounded-lg p-2 text-slate-500 disabled:opacity-30"><ArrowUp size={15} /></button>
                  <button type="button" disabled={index === sameDatePrizes.length - 1} onClick={() => movePrize(date, prize.id, 1)} aria-label={`Mover ${prize.name} para baixo`} className="rounded-lg p-2 text-slate-500 disabled:opacity-30"><ArrowDown size={15} /></button>
                  <button type="button" onClick={() => { setEditingPrize({ ...prize, gender: prize.gender || 'both', drawDate: date }); setIsNewPrize(false); }} aria-label={`Editar ${prize.name}`} className="rounded-lg p-2 text-indigo-600"><Edit2 size={16} /></button>
                  <button type="button" onClick={() => {
                    if (window.confirm(`Excluir o brinde "${prize.name}"? Essa ação não pode ser desfeita.`)) saveRaffle({ prizes: raffle.prizes.filter((item) => item.id !== prize.id) });
                  }} aria-label={`Remover ${prize.name}`} className="rounded-lg p-2 text-rose-500"><Trash2 size={16} /></button>
                </div>}
              </div>;
            })}</div>}

            {status === 'draft' && <div className="space-y-3 rounded-2xl bg-slate-50 p-4 text-center">
              <p className="text-xs font-bold text-slate-500">{baseEligible.length} participantes disponíveis · {confirmed} ganhador(es) confirmado(s)</p>
              {canOperateDraw && !isReadOnly && <button type="button" disabled={!group.prizes.length || !baseEligible.length} onClick={() => startGroup(date)} className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-amber-500 px-6 font-black text-white disabled:opacity-40"><Dices size={18} /> Iniciar sorteios deste dia</button>}
              {!baseEligible.length && <p className="text-xs font-bold text-rose-600">Ainda não há participantes elegíveis para esta data.</p>}
            </div>}

            {status === 'active' && <>
              {pending ? <div className="space-y-4 rounded-3xl border-2 border-amber-200 bg-amber-50 p-5 text-center">
                {groupPendingPrize?.imageUrl && <img src={groupPendingPrize.imageUrl} alt={pending.prizeName} className="mx-auto h-32 max-w-full rounded-2xl object-contain" />}
                <p className="text-xs font-black uppercase tracking-wider text-amber-700">{pending.prizeName} · rodada {pending.order} de {rounds}</p>
                {revealingDraw?.id === pending.id ? <div className="flex min-h-20 flex-col items-center justify-center gap-2" aria-live="polite" aria-atomic="true">
                  <span className="text-[10px] font-black uppercase tracking-widest text-amber-700">Sorteando ganhador</span>
                  <h4 className="max-w-full truncate text-3xl font-black text-slate-900">{rollingNames.length ? rollingNames[rollingNameIndex % rollingNames.length] : 'Sorteando…'}</h4>
                </div> : <>
                  <h4 className="text-3xl font-black text-slate-900">{pending.winnerName}</h4>
                  <p className="text-xs font-bold text-slate-500">Inscrição {pending.registrationId ?? '—'} · {pendingEligible.length} elegível(is) para este brinde</p>
                </>}
                {canOperateDraw && !isReadOnly && revealingDraw?.id !== pending.id && <div className="flex flex-wrap justify-center gap-2">
                  <button type="button" onClick={() => resolveDraw(date, 'confirmed')} className="inline-flex h-11 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-black text-white"><Check size={16} /> Confirmar ganhador</button>
                  {settings.requirePresence && <button type="button" onClick={() => resolveDraw(date, 'annulled', 'Participante ausente')} className="inline-flex h-11 items-center gap-2 rounded-xl bg-rose-600 px-4 text-xs font-black text-white"><CircleAlert size={16} /> Ausente · anular</button>}
                  <button type="button" onClick={() => { if (window.confirm('Anular esta revelação e devolver o participante à disputa?')) resolveDraw(date, 'annulled', 'Novo sorteio solicitado'); }} className="inline-flex h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-xs font-black text-slate-700"><RotateCcw size={16} /> Sortear novamente</button>
                </div>}
              </div> : currentPrize ? <div className="space-y-4 rounded-3xl bg-slate-50 p-5 text-center">
                {currentPrize.imageUrl && <img src={currentPrize.imageUrl} alt={currentPrize.name} className="mx-auto h-28 max-w-full rounded-2xl object-contain" />}
                <p className="text-xs font-black uppercase tracking-wider text-slate-500">Próximo brinde · {formatDate(date)}</p>
                <h4 className="text-2xl font-black text-slate-900">{currentPrize.name}</h4>
                <p className="text-xs font-bold text-slate-500">{remaining.length} participante(s) elegível(is) · {confirmed} ganhador(es) confirmado(s)</p>
                <div className="flex flex-wrap justify-center gap-2">
                  {canOperateDraw && !isReadOnly && <button type="button" disabled={!remaining.length} onClick={() => drawWinner(date)} className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-6 font-black text-white disabled:opacity-40"><Dices size={18} /> Sortear ganhador</button>}
                  <button type="button" onClick={() => setEligibleListDate(date)} className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-white px-5 font-black text-indigo-700"><UsersRound size={18} /> Ver elegíveis</button>
                </div>
                {!remaining.length && <p className="text-xs font-bold text-rose-600">Não há participantes elegíveis deste gênero restantes para esta data.</p>}
              </div> : <div className="rounded-xl bg-emerald-50 p-4 text-center text-sm font-black text-emerald-700">Todas as rodadas deste dia foram concluídas.</div>}

              <div className="flex items-center justify-between rounded-xl bg-slate-50 p-3 text-xs font-bold text-slate-600"><span>{confirmed} de {rounds} ganhador(es) confirmados</span><span>{baseEligible.length} elegível(is) nesta data</span></div>
              {canOperateDraw && !isReadOnly && <button type="button" onClick={() => finishGroup(date)} className="w-full rounded-xl border border-slate-200 py-3 text-xs font-black text-slate-600">Concluir sorteios desta data</button>}
            </>}

            {status === 'completed' && <div className="space-y-2 rounded-xl bg-emerald-50 p-4">
              <p className="text-center text-xs font-black text-emerald-700">Sorteios desta data concluídos · {confirmed} ganhador(es) confirmado(s)</p>
              {group.prizes.map((prize) => {
                const winners = group.draws.filter((draw) => draw.prizeId === prize.id && draw.status === 'confirmed');
                const noWinnerCount = Math.max(getPrizeUnawardedCount(prize), prize.quantity - winners.length);
                return <div key={prize.id} className="rounded-lg bg-white/80 p-3 text-xs text-slate-700"><span className="font-black">{prize.name}:</span> {winners.length ? winners.map((winner) => winner.winnerName).join(', ') : 'Sem ganhador'}{noWinnerCount > 0 ? ` · ${noWinnerCount} vaga(s) sem ganhador` : ''}</div>;
              })}
            </div>}
            {state.reopenedAt && status === 'active' && <p className="text-[10px] font-bold text-amber-600">Grupo reaberto em {new Date(state.reopenedAt).toLocaleString('pt-BR')}; os resultados anteriores permanecem no histórico.</p>}
          </section>
        );
      })}

      {overallStatus === 'completed' && groups.length > 0 && <p className="rounded-xl bg-emerald-50 p-4 text-center text-sm font-black text-emerald-700">Todos os grupos de datas foram concluídos.</p>}
      <RaffleLog draws={raffle.draws} prizes={raffle.prizes} getDrawDate={getDrawDate} />

      {editingPrize && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) { setEditingPrize(null); setIsNewPrize(false); } }}>
        <div role="dialog" aria-modal="true" aria-labelledby="raffle-prize-editor-title" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl">
          <div className="mb-5 flex items-center justify-between gap-3">
            <div><h3 id="raffle-prize-editor-title" className="text-lg font-black text-slate-800">{isNewPrize ? 'Adicionar brinde' : 'Editar brinde'}</h3><p className="text-xs font-bold text-slate-400">Data, quantidade, imagem e gênero elegível</p></div>
            <button type="button" onClick={() => { setEditingPrize(null); setIsNewPrize(false); }} aria-label="Fechar edição" className="rounded-xl bg-slate-100 p-2 text-slate-600"><X size={18} /></button>
          </div>
          <div className="space-y-4">
            <label className="block space-y-1 text-[10px] font-black text-slate-500">Nome do brinde
              <input autoFocus value={editingPrize.name} onChange={(e) => setEditingPrize({ ...editingPrize, name: e.target.value })} className="h-11 w-full rounded-xl border border-slate-200 px-3 text-sm font-bold text-slate-800" />
            </label>
            <label className="block space-y-1 text-[10px] font-black text-slate-500">Data do grupo de sorteio
              <input type="date" value={editingPrize.drawDate || fallbackDate} min={event.tournamentStartDate} max={event.tournamentEndDate} onChange={(e) => setEditingPrize({ ...editingPrize, drawDate: e.target.value })} className="h-11 w-full rounded-xl border border-slate-200 px-3 text-sm font-bold text-slate-800" />
            </label>
            <label className="block space-y-1 text-[10px] font-black text-slate-500">Quantidade de ganhadores
              <SteppedNumberInput min={1} step={1} value={editingPrize.quantity} onChange={(value) => setEditingPrize({ ...editingPrize, quantity: Math.max(1, Math.floor(Number(value) || 1)) })} aria-label="Quantidade de ganhadores" className="h-12 w-full rounded-xl border border-slate-200 bg-white px-4 text-sm font-black text-slate-800 outline-none" />
            </label>
            <div className="space-y-1">
              <p className="text-[10px] font-black text-slate-400">Gênero elegível</p>
              <div className="grid grid-cols-3 gap-2">
                {([
                  { value: 'F', label: 'Feminino', icon: <VenusIcon size={18} />, active: 'bg-pink-500 border-pink-500' },
                  { value: 'M', label: 'Masculino', icon: <MarsIcon size={18} />, active: 'bg-blue-500 border-blue-500' },
                  { value: 'both', label: 'Ambos', icon: <UsersRound size={18} />, active: 'bg-indigo-500 border-indigo-500' },
                ] as const).map((option) => <button key={option.value} type="button" onClick={() => setEditingPrize({ ...editingPrize, gender: option.value })} className={`flex h-11 items-center justify-center gap-2 rounded-xl border font-black text-xs transition-all active:scale-95 ${editingPrize.gender === option.value ? `${option.active} text-white` : 'border-slate-200 bg-slate-50 text-slate-500'}`}>
                  {option.icon} {option.label}
                </button>)}
              </div>
              <p className="text-[10px] font-semibold text-slate-400">Elegíveis para esta data: {getRemainingEntries(editingPrize.drawDate || fallbackDate).filter((entry) => !editingPrize.gender || editingPrize.gender === 'both' || entry.gender === editingPrize.gender).length} participante(s) com check-in.</p>
            </div>
            <div className="space-y-2">
              <p className="text-[10px] font-black text-slate-400">Imagem do brinde</p>
              {editingPrize.imageUrl && <img src={editingPrize.imageUrl} alt={`Imagem de ${editingPrize.name}`} className="h-36 w-full rounded-2xl border border-slate-100 bg-slate-50 object-contain" />}
              <div className="flex gap-2">
                <button type="button" disabled={isCompressingImage} onClick={() => prizeImageInputRef.current?.click()} className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-xs font-black text-slate-600 disabled:opacity-50"><Gift size={16} /> {isCompressingImage ? 'Carregando imagem…' : editingPrize.imageUrl ? 'Trocar imagem' : 'Carregar imagem'}</button>
                <button type="button" disabled={!editingPrize.imageUrl} onClick={() => setImagePreview(editingPrize.imageUrl || null)} className="flex h-11 items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 text-xs font-black text-indigo-700 disabled:opacity-40"><Eye size={16} /> Ver imagem</button>
                {editingPrize.imageUrl && <button type="button" onClick={() => setEditingPrize({ ...editingPrize, imageUrl: undefined })} aria-label="Remover imagem" className="flex h-11 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-3 text-rose-600"><Trash2 size={16} /></button>}
              </div>
              <input ref={prizeImageInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => void loadPrizeImage(e.target.files?.[0])} />
            </div>
            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => { setEditingPrize(null); setIsNewPrize(false); }} className="h-11 flex-1 rounded-xl border border-slate-200 font-black text-xs text-slate-600">Cancelar</button>
              <button type="button" disabled={!editingPrize.name.trim() || !editingPrize.drawDate || isCompressingImage} onClick={savePrize} className="h-11 flex-1 rounded-xl bg-amber-500 font-black text-xs text-white disabled:opacity-40">Salvar brinde</button>
            </div>
          </div>
        </div>
      </div>}

      {imagePreview && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/80 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setImagePreview(null); }}>
        <div className="relative max-h-[90vh] max-w-[92vw] rounded-2xl bg-white p-2 shadow-2xl">
          <button type="button" onClick={() => setImagePreview(null)} aria-label="Fechar imagem" className="absolute -right-3 -top-3 z-10 rounded-full bg-white p-2 text-slate-700 shadow"><X size={18} /></button>
          <img src={imagePreview} alt="Imagem do brinde" className="max-h-[85vh] max-w-[88vw] rounded-xl object-contain" />
        </div>
      </div>}

      {eligibleListDate && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setEligibleListDate(null); }}>
        <div role="dialog" aria-modal="true" aria-labelledby="raffle-eligible-title" className="max-h-[85vh] w-full max-w-lg overflow-hidden rounded-3xl bg-white shadow-2xl">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 p-5">
            <div><h3 id="raffle-eligible-title" className="text-lg font-black text-slate-800">Participantes elegíveis</h3><p className="text-xs font-bold text-slate-400">{formatDate(eligibleListDate)} · {eligibleListEntries.length} participante(s)</p></div>
            <button type="button" onClick={() => setEligibleListDate(null)} aria-label="Fechar lista" className="rounded-xl bg-slate-100 p-2 text-slate-600"><X size={18} /></button>
          </div>
          <div className="max-h-[65vh] space-y-2 overflow-y-auto p-4">
            {eligibleListEntries.length === 0 ? <p className="py-8 text-center text-sm font-bold text-slate-400">Não há participantes elegíveis para esta data.</p> : eligibleListEntries.map((entry, index) => <div key={entry.email || entry.pin || entry.registrationId || index} className="flex items-center gap-3 rounded-xl border border-slate-100 p-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-xs font-black text-indigo-600">{index + 1}</span>
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-black text-slate-800">{entry.nickname || entry.name}</p><p className="text-[10px] font-bold text-slate-400">Inscrição {entry.registrationId ?? '—'} · {entry.gender === 'F' ? 'Feminino' : entry.gender === 'M' ? 'Masculino' : 'Gênero não informado'}</p></div>
            </div>)}
          </div>
          <div className="border-t border-slate-100 p-4 text-right"><button type="button" onClick={() => setEligibleListDate(null)} className="h-10 rounded-xl bg-slate-800 px-5 text-xs font-black text-white">Fechar</button></div>
        </div>
      </div>}
    </section>
  );
};
