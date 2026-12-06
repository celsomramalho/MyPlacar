import React, { useEffect, useMemo, useState } from 'react';
import { Layers, Clock, Radio, RotateCcw, ChevronDown, Settings2, Save, Loader2, Check } from 'lucide-react';
import { SteppedNumberInput } from '@shared/components/SteppedNumberInput';
import { formatWaitDuration } from '../utils/formatWaitDuration';

export interface QueueHeaderStatsProps {
  visibleMatchesCount: number;
  totalUnfinishedCount: number;
  freeCourtsCount: number;
  busyCourtsCount: number;
  interdictedCourtsCount: number;
  totalCourtsCount: number;
  averageMatchDurationMinutes: number;
  isDurationEstimated: boolean;
  finishedMatchesCountWithDuration: number;
  isReadOnly?: boolean;
  onResetDurationHistory?: () => void;
  nextCourtFreeWaitMinutes?: number;
  nextCourtFreeTimeStr?: string;
  title?: string;
  subtitle?: string;
  compact?: boolean;
  onViewCourtBoard?: () => void;
  courtsCount?: number;
  courtNames?: string[];
  queueMatchesPerCourt?: number;
  showCourtsConfig?: boolean;
  canEditCourtsConfig?: boolean;
  onSaveCourtsConfig?: (courtsCount: number, courtNames: string[], queueMatchesPerCourt: number) => Promise<{ ok: boolean; error?: string }>;
}

export const QueueHeaderStats: React.FC<QueueHeaderStatsProps> = ({
  visibleMatchesCount,
  totalUnfinishedCount,
  freeCourtsCount,
  busyCourtsCount,
  interdictedCourtsCount,
  totalCourtsCount,
  averageMatchDurationMinutes,
  isDurationEstimated,
  finishedMatchesCountWithDuration,
  isReadOnly = false,
  onResetDurationHistory,
  nextCourtFreeWaitMinutes,
  title = 'Gerenciar fila',
  subtitle = 'Controle de quadras ao vivo e fila única dinâmica de partidas.',
  compact = false,
  onViewCourtBoard,
  courtsCount,
  courtNames,
  queueMatchesPerCourt,
  showCourtsConfig = false,
  canEditCourtsConfig = false,
  onSaveCourtsConfig,
}) => {
  const [isCourtsConfigOpen, setIsCourtsConfigOpen] = useState(false);

  const savedCount = courtsCount ?? courtNames?.length ?? totalCourtsCount ?? 0;
  const savedMatchesPerCourt = Math.max(1, Math.floor(Number(queueMatchesPerCourt ?? 4) || 4));
  const savedNames = useMemo(
    () =>
      courtNames && courtNames.length > 0
        ? courtNames
        : savedCount > 0
        ? Array.from({ length: savedCount }, (_, index) => `Quadra ${index + 1}`)
        : [],
    [courtNames, savedCount]
  );

  const [draftCountInput, setDraftCountInput] = useState<string>(savedCount > 0 ? String(savedCount) : '');
  const [draftNames, setDraftNames] = useState<string[]>(savedNames);
  const [draftMatchesPerCourtInput, setDraftMatchesPerCourtInput] = useState<string>(String(savedMatchesPerCourt));
  const [isSavingCourts, setIsSavingCourts] = useState(false);
  const [courtsSaveError, setCourtsSaveError] = useState<string | null>(null);
  const [courtsSaveSuccess, setCourtsSaveSuccess] = useState(false);

  useEffect(() => {
    if (isSavingCourts) return;
    setDraftCountInput(savedCount > 0 ? String(savedCount) : '');
    setDraftNames(savedNames);
    setDraftMatchesPerCourtInput(String(savedMatchesPerCourt));
  }, [savedCount, savedNames, savedMatchesPerCourt, isSavingCourts]);

  const parsedDraftCount = draftCountInput.trim()
    ? Math.max(1, Math.floor(Number(draftCountInput) || 1))
    : 0;
  const parsedDraftMatchesPerCourt = draftMatchesPerCourtInput.trim()
    ? Math.max(1, Math.floor(Number(draftMatchesPerCourtInput) || 1))
    : 0;

  const hasCourtsChanges = useMemo(() => {
    if (parsedDraftCount <= 0 || parsedDraftMatchesPerCourt <= 0) return false;
    if (parsedDraftCount !== savedCount) return true;
    if (parsedDraftMatchesPerCourt !== savedMatchesPerCourt) return true;
    for (let i = 0; i < parsedDraftCount; i += 1) {
      const draftVal = (draftNames[i] ?? `Quadra ${i + 1}`).trim() || `Quadra ${i + 1}`;
      const savedVal = (savedNames[i] ?? `Quadra ${i + 1}`).trim() || `Quadra ${i + 1}`;
      if (draftVal !== savedVal) return true;
    }
    return false;
  }, [parsedDraftCount, parsedDraftMatchesPerCourt, savedCount, savedMatchesPerCourt, draftNames, savedNames]);

  const handleSaveCourts = async () => {
    if (!canEditCourtsConfig || !onSaveCourtsConfig || isSavingCourts || parsedDraftCount <= 0 || parsedDraftMatchesPerCourt <= 0) return;
    setIsSavingCourts(true);
    setCourtsSaveError(null);
    setCourtsSaveSuccess(false);
    try {
      const namesToSave = Array.from({ length: parsedDraftCount }, (_, i) => draftNames[i] ?? `Quadra ${i + 1}`);
      const result = await onSaveCourtsConfig(parsedDraftCount, namesToSave, parsedDraftMatchesPerCourt);
      if (!result.ok) {
        setCourtsSaveError(result.error || 'Não foi possível salvar as quadras.');
        return;
      }
      setCourtsSaveSuccess(true);
      setTimeout(() => setCourtsSaveSuccess(false), 2500);
    } finally {
      setIsSavingCourts(false);
    }
  };

  const statusAndMetaSection = (
    <>
      {/* Indicativos de status das quadras: Livre e Ocupadas sempre na mesma linha */}
      <div className={`flex items-center gap-1.5 flex-wrap ${compact ? 'mt-1.5' : 'mt-3'}`}>
        <div className="flex items-center gap-1.5 flex-nowrap shrink-0">
          <span className={`inline-flex items-center gap-1.5 rounded-xl font-black bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap ${compact ? 'px-2 py-1 text-[10px]' : 'px-2.5 py-1 sm:px-3 sm:py-1.5 text-[11px] sm:text-xs'}`}>
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
            {freeCourtsCount} {freeCourtsCount === 1 ? 'livre' : 'livres'}
          </span>
          <span className={`inline-flex items-center gap-1.5 rounded-xl font-black bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap ${compact ? 'px-2 py-1 text-[10px]' : 'px-2.5 py-1 sm:px-3 sm:py-1.5 text-[11px] sm:text-xs'}`}>
            <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
            {busyCourtsCount} {busyCourtsCount === 1 ? 'ocupada' : 'ocupadas'}
          </span>
        </div>
        {interdictedCourtsCount > 0 && (
          <span className={`inline-flex items-center gap-1.5 rounded-xl font-black bg-red-50 text-red-700 border border-red-200 whitespace-nowrap ${compact ? 'px-2 py-1 text-[10px]' : 'px-2.5 py-1 sm:px-3 sm:py-1.5 text-[11px] sm:text-xs'}`}>
            <span className="w-2 h-2 rounded-full bg-red-500 shrink-0" />
            {interdictedCourtsCount} {interdictedCourtsCount === 1 ? 'interditada' : 'interditadas'}
          </span>
        )}
        {!compact && <span className="inline-flex items-center gap-1.5 text-[10px] font-black px-2.5 py-1 rounded-xl bg-slate-100 text-slate-700 border border-slate-200 whitespace-nowrap">
          <Clock size={11} className="text-slate-500" />
          Duração média: {averageMatchDurationMinutes} min {isDurationEstimated ? '(estimada)' : `(${finishedMatchesCountWithDuration} jogos)`}
        </span>}
        {!compact && !isReadOnly && !isDurationEstimated && onResetDurationHistory && (
          <button
            type="button"
            onClick={onResetDurationHistory}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-black text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 transition-colors whitespace-nowrap"
            title="Descartar a amostra de durações e voltar ao tempo configurado no evento"
          >
            <RotateCcw size={11} />
            Zerar histórico
          </button>
        )}
        {freeCourtsCount === 0 && nextCourtFreeWaitMinutes !== undefined && (
          <span className="inline-flex items-center gap-1.5 text-[10px] font-black px-2.5 py-1 rounded-xl bg-sky-50 text-sky-800 border border-sky-200 whitespace-nowrap">
            <Clock size={11} className="text-sky-600" />
            Próxima liberação: ~{nextCourtFreeWaitMinutes} min (~{formatWaitDuration(nextCourtFreeWaitMinutes)})
          </span>
        )}
      </div>

      {/* Volume de partidas da fila, logo abaixo dos indicadores das quadras */}
      <p className={`font-bold text-slate-500 ${compact ? 'text-[10px] mt-1.5' : 'text-xs mt-2'}`}>
        Exibindo{' '}
        <span className="font-black text-slate-700">{visibleMatchesCount}</span>
        {' '}de{' '}
        <span className="font-black text-slate-700">{totalUnfinishedCount}</span>
        {' '}partidas não finalizadas
        {totalUnfinishedCount > visibleMatchesCount && (
          <span className="ml-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-black bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap">
            +{totalUnfinishedCount - visibleMatchesCount} não exibidas
          </span>
        )}
      </p>
    </>
  );

  return (
    <div className={`bg-white ${compact ? 'p-2.5 rounded-2xl' : 'p-4 sm:p-5 rounded-3xl'} border border-slate-100 shadow-sm overflow-hidden`}>
      {compact ? (
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="min-w-0 flex-1">
            {statusAndMetaSection}
          </div>
          {onViewCourtBoard && (
            <button type="button" onClick={onViewCourtBoard} className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-[11px] font-black text-white shadow-sm hover:bg-slate-700">
              <Radio size={15} /> Painel para TV
            </button>
          )}
        </div>
      ) : (
        <div>
          {/* Título e subtítulo */}
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-sm shrink-0 mt-0.5">
              <Layers size={20} />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-xl font-black text-slate-800 tracking-tight">
                {title}
              </h2>
              <p className="text-xs text-slate-400 font-bold mt-0.5 leading-snug">
                {subtitle}
              </p>
            </div>
          </div>

          {/* Botão Painel para TV abaixo do texto "Controle de quadras ..." */}
          {onViewCourtBoard && (
            <div className="mt-3">
              <button
                type="button"
                onClick={onViewCourtBoard}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-black text-white shadow-sm hover:bg-slate-700 active:scale-[0.99] transition-all cursor-pointer"
              >
                <Radio size={15} /> Painel para TV
              </button>
            </div>
          )}

          {/* Bloco recolhível de quantidade e nomes das quadras abaixo do Painel para TV */}
          {showCourtsConfig && (
            <div className="mt-3 rounded-2xl border border-slate-200 bg-slate-50/70 overflow-hidden">
              <button
                type="button"
                onClick={() => setIsCourtsConfigOpen((prev) => !prev)}
                aria-expanded={isCourtsConfigOpen}
                className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left hover:bg-slate-100/80 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0 flex-wrap">
                  <Settings2 size={15} className="text-slate-600 shrink-0" />
                  <span className="text-xs font-black text-slate-700">
                    Quadras do evento
                  </span>
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600 shrink-0">
                    {savedCount} {savedCount === 1 ? 'quadra' : 'quadras'}
                  </span>
                  {hasCourtsChanges && canEditCourtsConfig && (
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 shrink-0">
                      Não salvo
                    </span>
                  )}
                </div>
                <ChevronDown
                  size={16}
                  className={`text-slate-400 shrink-0 transition-transform duration-200 ${isCourtsConfigOpen ? 'rotate-180' : ''}`}
                />
              </button>

              {isCourtsConfigOpen && (
                <div className="px-3.5 pb-3.5 pt-3 space-y-3 border-t border-slate-200 bg-white">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-slate-400 ml-1">
                      Quantidade de quadras
                    </label>
                    <SteppedNumberInput
                      min={1}
                      value={draftCountInput}
                      disabled={!canEditCourtsConfig || isSavingCourts}
                      onChange={(rawValue) => {
                        setCourtsSaveError(null);
                        setCourtsSaveSuccess(false);
                        setDraftCountInput(rawValue);
                        const count = rawValue ? Math.max(1, Math.floor(Number(rawValue) || 1)) : 0;
                        if (count > 0) {
                          setDraftNames((prev) =>
                            Array.from({ length: count }, (_, i) => prev[i] ?? savedNames[i] ?? `Quadra ${i + 1}`)
                          );
                        }
                      }}
                      placeholder="ex: 4"
                      className="w-full h-11 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-4 font-black text-sm outline-none"
                    />
                  </div>

                  {parsedDraftCount > 0 && (
                    <div className="space-y-2 bg-slate-100 p-3 rounded-2xl border border-slate-200">
                      <label className="text-[10px] font-black text-slate-500 tracking-wider block ml-1">
                        Nomes das quadras
                      </label>
                      <div className="grid grid-cols-1 gap-2">
                        {Array.from({ length: parsedDraftCount }).map((_, index) => {
                          const val = draftNames[index] !== undefined ? draftNames[index] : `Quadra ${index + 1}`;
                          return (
                            <div key={index} className="flex items-center gap-2">
                              <span className="text-[11px] font-black text-slate-400 w-16 text-right shrink-0">
                                Quadra {index + 1}:
                              </span>
                              <input
                                type="text"
                                value={val}
                                disabled={!canEditCourtsConfig || isSavingCourts}
                                onChange={(e) => {
                                  setCourtsSaveError(null);
                                  setCourtsSaveSuccess(false);
                                  const nextVal = e.target.value;
                                  setDraftNames((prev) => {
                                    const updated = Array.from(
                                      { length: parsedDraftCount },
                                      (_, i) => prev[i] ?? savedNames[i] ?? `Quadra ${i + 1}`
                                    );
                                    updated[index] = nextVal;
                                    return updated;
                                  });
                                }}
                                className="flex-1 h-9 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-lg px-3 font-bold text-xs outline-none"
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-slate-400 ml-1">
                      Exibir quantas partidas por quadra
                    </label>
                    <SteppedNumberInput
                      min={1}
                      step={1}
                      value={draftMatchesPerCourtInput}
                      disabled={!canEditCourtsConfig || isSavingCourts}
                      onChange={(rawValue) => {
                        setCourtsSaveError(null);
                        setCourtsSaveSuccess(false);
                        setDraftMatchesPerCourtInput(rawValue);
                      }}
                      className="w-full h-11 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-4 font-black text-sm outline-none"
                    />
                    <p className="ml-1 text-[10px] font-semibold text-slate-400">
                      Padrão: 4 partidas por quadra disponível.
                    </p>
                  </div>

                  {courtsSaveError && (
                    <p className="text-[11px] font-bold text-rose-600 px-1">
                      {courtsSaveError}
                    </p>
                  )}

                  {canEditCourtsConfig ? (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[10px] font-bold text-slate-400">
                        {courtsSaveSuccess ? (
                          <span className="inline-flex items-center gap-1 text-emerald-600 font-black">
                            <Check size={12} /> Quadras salvas
                          </span>
                        ) : hasCourtsChanges ? (
                          'Clique em salvar para atualizar a fila.'
                        ) : (
                          'Nenhuma alteração pendente.'
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleSaveCourts()}
                        disabled={!hasCourtsChanges || isSavingCourts || parsedDraftCount <= 0 || parsedDraftMatchesPerCourt <= 0}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:bg-slate-200 disabled:text-slate-400 px-3.5 py-2 text-xs font-black text-white shadow-sm transition-all cursor-pointer disabled:cursor-not-allowed"
                      >
                        {isSavingCourts ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                        {isSavingCourts ? 'Salvando...' : 'Salvar quadras'}
                      </button>
                    </div>
                  ) : (
                    <p className="text-[10px] font-bold text-slate-400 px-1">
                      Somente o administrador principal pode alterar a quantidade e os nomes das quadras.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {statusAndMetaSection}
        </div>
      )}
    </div>
  );
};
