import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  DollarSign,
  ExternalLink,
  Eye,
  FileText,
  Gavel,
  Image as ImageIcon,
  Info,
  KeyRound,
  Layers,
  Loader2,
  MapPin,
  Menu,
  Save,
  Settings,
  ShieldCheck,
  Sparkles,
  Trophy,
  X,
  Download,
  Upload,
  FileSpreadsheet,
  Gift,
} from 'lucide-react';
import {
  EVENT_STATUS_OPTIONS,
  EVENT_TYPE_OPTIONS,
  DRAW_TYPE_OPTIONS,
  TEAM_DRAW_TYPE_OPTIONS,
  EVENT_PAYMENT_TYPE_OPTIONS,
  EVENT_REGISTRATION_TYPE_OPTIONS,
  TECHNICAL_TIE_BREAK_OPTIONS,
  type EventStatusOption,
  type EventTypeOption,
  type DrawTypeOption,
  type TeamDrawTypeOption,
  type EventPaymentTypeOption,
  type EventRegistrationTypeOption,
  type TechnicalTieBreakOption,
  type TeamFormationMode,
  type TournamentEvent,
  type Super8PredictorSettings,
  isSimplifiedRegistrationEvent,
  resolveTeamFormationMode,
} from '@modules/events/types';
import { Button } from '@shared/components/Button';
import { SteppedNumberInput } from '@shared/components/SteppedNumberInput';
import { Toggle } from '@shared/components/Toggle';
import { isRankingEvent, isSuper8DuplasEvent } from '@modules/events/services/eventTypeHelpers';
import { openPdfOrUrl } from '@modules/events/services/openRegulationPdf';
import { getEventPaymentStats } from '@modules/events/services/eventPaymentStats';
import { EventCoAdminsManager } from './EventCoAdminsManager';
import { EventJudgesManager } from './EventJudgesManager';
import { EventHelpersManager } from './EventHelpersManager';
import { EventMatchRulesEditor } from './EventMatchRulesEditor';
import { SPORT_GROUPS, SPORT_LIST } from '../../../../constants';
import type { FirebaseAdminSportIcon } from '@infra/firebase/adminIcons';
import type { EventSportRules } from '@modules/events/types';
import { getDefaultRulesForSport } from '@modules/events/domain/rules/eventMatchRules';
import { resolveSharedSuper8PredictorSettings } from '@modules/events/services/super8PredictorSettings';
import { getDb } from '@infra/firebase';
import { exportEventActivities, exportEventRegistrationsAndReceipts } from '@modules/events/services/eventRegistrationExports';
import { saveAdminEvent } from '@infra/firebase/adminEvents';
import {
  buildEventBackup,
  downloadEventBackup,
  readEventBackupFromFile,
  restoreEventEntriesToFirestore,
} from '@modules/events/services/eventBackupService';

// ─── Bloco Accordion & Itens de Menu ──────────────────────────────────────────

export type EventConfigBlockKey =
  | 'evento'
  | 'configuracoes'
  | 'sorteios'
  | 'motorPreditivo'
  | 'coadministradores'
  | 'gruposCategorias'
  | 'juizes'
  | 'auxiliares'
  | 'valores'
  | 'informacoes'
  | 'localizacao'
  | 'datas'
  | 'esporte';

export interface EventBlockMenuItem {
  key: EventConfigBlockKey;
  label: string;
  icon: React.ComponentType<{ size?: number | string; className?: string }>;
  isAdminOnly?: boolean;
}

export const EVENT_CONFIG_BLOCKS: EventBlockMenuItem[] = [
  { key: 'evento', label: 'Evento', icon: Trophy, isAdminOnly: true },
  { key: 'configuracoes', label: 'Configurações', icon: Settings, isAdminOnly: true },
  { key: 'motorPreditivo', label: 'Motor preditivo', icon: Sparkles, isAdminOnly: true },
  { key: 'coadministradores', label: 'Co-administradores', icon: ShieldCheck, isAdminOnly: true },
  { key: 'gruposCategorias', label: 'Grupos de categorias', icon: Layers, isAdminOnly: true },
  { key: 'valores', label: 'Valores', icon: DollarSign, isAdminOnly: true },
  { key: 'informacoes', label: 'Informações', icon: Info, isAdminOnly: false },
  { key: 'localizacao', label: 'Localização', icon: MapPin, isAdminOnly: false },
  { key: 'datas', label: 'Datas', icon: CalendarDays, isAdminOnly: false },
  { key: 'esporte', label: 'Esporte', icon: Activity, isAdminOnly: false },
  { key: 'juizes', label: 'Juízes', icon: Gavel, isAdminOnly: false },
  { key: 'auxiliares', label: 'Auxiliares do evento', icon: ShieldCheck, isAdminOnly: false },
  { key: 'sorteios', label: 'Sorteios', icon: Gift },
];

interface FormBlockProps {
  id?: string;
  title: string;
  icon: React.ComponentType<{ size?: number | string; className?: string }>;
  isOpen: boolean;
  onToggle: () => void;
  isAdminOnly?: boolean;
  children: React.ReactNode;
}

interface PredictorNumberInputProps {
  value: number;
  step: number;
  min?: number;
  max?: number;
  disabled: boolean;
  className: string;
  onCommit: (value: number) => void;
}

const PredictorNumberInput: React.FC<PredictorNumberInputProps> = ({ value, step, min, max, disabled, className, onCommit }) => {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  return (
    <SteppedNumberInput
      value={draft}
      step={step}
      min={min ?? 1}
      max={max}
      disabled={disabled}
      onChange={setDraft}
      onBlur={(event) => {
        const raw = event.currentTarget.value;
        const parsed = Number(raw);
        if (raw.trim() && Number.isFinite(parsed)) {
          const bounded = Math.max(min ?? 1, max === undefined ? parsed : Math.min(max, parsed));
          setDraft(String(bounded));
          onCommit(bounded);
        } else setDraft(String(value));
      }}
      className={className}
    />
  );
};

const FormBlock: React.FC<FormBlockProps> = ({ id, title, icon: Icon, isOpen, onToggle, isAdminOnly, children }) => {
  const blockOrder: Record<string, number> = {
    'event-block-evento': 1,
    'event-block-configuracoes': 2,
    'event-block-motorPreditivo': 3,
    'event-block-coadministradores': 4,
    'event-block-gruposCategorias': 5,
    'event-block-valores': 6,
    'event-block-informacoes': 7,
    'event-block-localizacao': 8,
    'event-block-datas': 9,
    'event-block-esporte': 10,
    'event-block-juizes': 11,
    'event-block-auxiliares': 12,
    'event-block-sorteios': 13,
  };
  return (
  <div id={id} style={{ order: id ? blockOrder[id] : undefined }} className="rounded-2xl border border-slate-200 bg-white overflow-hidden scroll-mt-4">
    <button
      type="button"
      onClick={onToggle}
      className="w-full flex items-center justify-between px-4 py-3.5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
    >
      <div className="flex items-center gap-2.5">
        <Icon size={18} className="text-slate-600 shrink-0" />
        <span className="text-sm font-black text-slate-700">{title}</span>
        {isAdminOnly && (
          <span className="text-[10px] bg-amber-100 text-amber-700 font-black px-2 py-0.5 rounded-full">
            Admin
          </span>
        )}
      </div>
      <ChevronDown
        size={16}
        className={`text-slate-400 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
      />
    </button>
    {isOpen && (
      <div className="px-4 pb-4 pt-3 space-y-4 border-t border-slate-100">
        {children}
      </div>
    )}
  </div>
  );
};

interface CategoryGroupsEditorProps {
  groups: string[];
  categories: NonNullable<TournamentEvent['categories']>;
  disabled: boolean;
  onChange: (groups: string[], categories: NonNullable<TournamentEvent['categories']>) => void;
}

const CategoryGroupsEditor: React.FC<CategoryGroupsEditorProps> = ({ groups, categories, disabled, onChange }) => {
  const [newGroup, setNewGroup] = useState('');
  const addGroup = () => {
    const name = newGroup.trim();
    if (!name || groups.some((group) => group.trim().toLowerCase() === name.toLowerCase())) return;
    onChange([...groups, name], categories);
    setNewGroup('');
  };

  const removeGroup = (group: string) => {
    onChange(
      groups.filter((item) => item !== group),
      categories.map((category) => category.categoryGroup === group ? { ...category, categoryGroup: undefined } : category)
    );
  };

  return (
    <div className="space-y-3">
      <p className="text-xs font-bold text-slate-500">Categorias do mesmo grupo não poderão ser escolhidas juntas na inscrição do atleta.</p>
      <div className="flex gap-2">
        <input
          value={newGroup}
          disabled={disabled}
          onChange={(event) => setNewGroup(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addGroup(); } }}
          placeholder="Nome do grupo, ex.: Feminino"
          className="min-w-0 flex-1 h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold outline-none focus:border-emerald-500 disabled:bg-slate-100"
        />
        <button type="button" disabled={disabled || !newGroup.trim()} onClick={addGroup} className="rounded-xl bg-emerald-600 px-4 text-xs font-black text-white disabled:opacity-50">Adicionar</button>
      </div>
      {groups.length === 0 ? (
        <p className="rounded-xl bg-slate-50 p-3 text-xs font-bold text-slate-400">Nenhum grupo criado. Categorias sem grupo continuam sem restrição.</p>
      ) : (
        <div className="space-y-2">
          {groups.map((group) => {
            const assigned = categories.filter((category) => category.categoryGroup === group).length;
            return (
              <div key={group} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2">
                <span className="text-xs font-black text-slate-700">{group} <span className="font-bold text-slate-400">({assigned} {assigned === 1 ? 'categoria' : 'categorias'})</span></span>
                <button type="button" disabled={disabled} onClick={() => removeGroup(group)} className="text-xs font-black text-rose-600 disabled:opacity-50">Remover</button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ─── Props ────────────────────────────────────────────────────────────────────

export interface EventConfigFormProps {
  editingEvent: TournamentEvent;
  isReadOnlyRegistration: boolean;
  canManageEventAdmins: boolean;
  canRestoreEventBackup?: boolean;
  canManageEventHelpers: boolean;
  isSavingEvent: boolean;
  bannerInputRef: React.RefObject<HTMLInputElement>;
  coAdminNamesByPin: Record<string, string>;
  judgeNamesByPin?: Record<string, string>;
  adminEmail?: string;
  adminPin?: string;
  initialBlock?: string;
  activeSports?: FirebaseAdminSportIcon[];
  onChangeEditingEvent: (event: TournamentEvent | null) => void;
  onSaveEvent: () => void;
  onUpdateEvent?: (event: TournamentEvent) => void;
  onClose: () => void;
}

// ─── Componente Principal ─────────────────────────────────────────────────────

export const EventConfigForm: React.FC<EventConfigFormProps> = ({
  editingEvent,
  isReadOnlyRegistration,
  canManageEventAdmins,
  canRestoreEventBackup = false,
  canManageEventHelpers,
  isSavingEvent,
  bannerInputRef,
  coAdminNamesByPin,
  judgeNamesByPin = {},
  adminEmail,
  adminPin,
  initialBlock,
  activeSports,
  onChangeEditingEvent,
  onSaveEvent,
  onUpdateEvent,
  onClose,
}) => {
  const regulationInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isExportingBackup, setIsExportingBackup] = useState(false);
  const [isRestoringBackup, setIsRestoringBackup] = useState(false);
  const [isExportingActivities, setIsExportingActivities] = useState(false);
  const [isExportingRegistrationData, setIsExportingRegistrationData] = useState(false);
  const [restoreConfirm, setRestoreConfirm] = useState<null | { event: TournamentEvent; entries: import('@modules/events/types').TournamentEntry[] }>(null);

  const eventFeeStats = React.useMemo(() => {
    const stats = getEventPaymentStats(editingEvent);
    const feePercent = editingEvent.marketplaceFeePercent ?? 10;
    const platformFeeAmount = stats.totalDue * (feePercent / 100);
    return {
      totalDue: stats.totalDue,
      platformFeeAmount,
      feePercent,
    };
  }, [editingEvent]);

  const handleExportBackup = async () => {
    if (isExportingBackup) return;
    setIsExportingBackup(true);
    try {
      const backup = await buildEventBackup(editingEvent, adminEmail);
      downloadEventBackup(backup);
    } catch (err) {
      console.error('[Backup] Erro ao exportar:', err);
      alert('Erro ao gerar backup. Tente novamente.');
    } finally {
      setIsExportingBackup(false);
    }
  };

  const handleExportActivities = async () => {
    if (isExportingActivities) return;
    setIsExportingActivities(true);
    try {
      await exportEventActivities(editingEvent);
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Não foi possível exportar as atividades.');
    } finally {
      setIsExportingActivities(false);
    }
  };

  const handleExportRegistrationData = async () => {
    if (isExportingRegistrationData) return;
    setIsExportingRegistrationData(true);
    try {
      await exportEventRegistrationsAndReceipts(editingEvent);
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Não foi possível exportar inscritos e comprovantes.');
    } finally {
      setIsExportingRegistrationData(false);
    }
  };

  const handleRestoreBackup = async () => {
    if (isRestoringBackup) return;
    setIsRestoringBackup(true);
    try {
      const result = await readEventBackupFromFile();
      if (!result.ok) {
        if (result.error !== 'Cancelado.') alert(result.error);
        return;
      }

      let currentPin = (editingEvent.pin || '').trim();
      const backupPin = (result.event.pin || '').trim();

      // Caso esteja criando um novo evento que ainda não possui PIN
      if (!currentPin) {
        const inputPin = window.prompt(
          `O evento atual ainda não tem PIN definido.\n\nDigite o PIN para este evento (ex: ${backupPin}_teste):`,
          `${backupPin}_teste`
        );
        if (!inputPin || !inputPin.trim()) {
          alert('Restauração cancelada: PIN não informado.');
          return;
        }
        currentPin = inputPin.trim().toUpperCase();
      } else if (currentPin.toUpperCase() !== backupPin.toUpperCase()) {
        const proceed = window.confirm(
          `Atenção: Este backup pertence ao evento original com PIN "${result.event.pin}" (${result.event.name || 'Sem nome'}).\n\nVocê está configurando o evento com PIN "${currentPin}".\n\nDeseja restaurar todos os dados deste backup adaptando para o evento "${currentPin}"?`
        );
        if (!proceed) return;
      }

      setRestoreConfirm({
        event: {
          ...result.event,
          pin: currentPin,
          name: editingEvent.name || result.event.name,
        },
        entries: result.entries,
      });
    } catch (err) {
      console.error('[Backup] Erro ao restaurar:', err);
      alert('Erro ao ler o arquivo de backup.');
    } finally {
      setIsRestoringBackup(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreConfirm) return;
    setIsRestoringBackup(true);
    try {
      const db = getDb();
      const targetPin = restoreConfirm.event.pin;
      const updated: TournamentEvent = {
        ...restoreConfirm.event,
        pin: targetPin,
        entries: restoreConfirm.entries,
      };

      // 1. Salva o documento do evento no Firestore
      if (db && targetPin) {
        await saveAdminEvent(db, updated, adminEmail, adminPin);
      }

      // 2. Salva as inscrições do backup no Firestore na subcoleção do evento
      let restoredEntriesCount = 0;
      if (restoreConfirm.entries.length > 0 && targetPin) {
        restoredEntriesCount = await restoreEventEntriesToFirestore(
          targetPin,
          restoreConfirm.entries,
          adminEmail
        );
      }

      // 3. Atualiza formulário na memória
      onChangeEditingEvent(updated);
      onUpdateEvent?.(updated);

      setRestoreConfirm(null);
      alert(`Backup restaurado e salvo com sucesso no evento "${targetPin}"!\n\n• Configurações restauradas\n• ${restoredEntriesCount} inscrição(ões) gravada(s)`);
    } catch (err) {
      console.error('[Backup] Erro ao aplicar restauração:', err);
      alert('Erro ao aplicar dados do backup.');
    } finally {
      setIsRestoringBackup(false);
    }
  };
  const [helperPins, setHelperPins] = useState(editingEvent.helperPins || []);
  useEffect(() => setHelperPins(editingEvent.helperPins || []), [editingEvent.pin, editingEvent.helperPins]);

  // ── Esporte e Categoria do Esporte ──────────────────────────────────────────
  const allSports = React.useMemo(() => {
    if (activeSports && activeSports.length > 0) {
      return activeSports;
    }
    return SPORT_LIST.map((s) => ({
      id: s.id,
      name: s.name,
      url: s.defaultIcon || '',
      group: s.group,
      engine: s.engine,
      isActive: s.isActive,
    }));
  }, [activeSports]);

  const currentSportId = editingEvent.sportId || editingEvent.config?.sportType || 'beach-tennis';
  const currentSport = allSports.find((s) => s.id === currentSportId);
  const currentSportGroup = editingEvent.sportGroup || currentSport?.group || 'raquetes';

  const availableSportsForGroup = React.useMemo(() => {
    const list = allSports.filter((s) => (s.group || 'raquetes') === currentSportGroup);
    return list.length > 0 ? list : allSports;
  }, [allSports, currentSportGroup]);

  const handleSportGroupChange = (newGroup: string) => {
    const sportsInGroup = allSports.filter((s) => (s.group || 'raquetes') === newGroup);
    const firstSport = sportsInGroup[0];
    const newSportId = firstSport?.id || '';
    const newSportName = firstSport?.name || '';
    const defaultRules = getDefaultRulesForSport(newSportId);
    const newSportRules: EventSportRules = {
      defaultRules,
      customPhasesEnabled: false,
      phaseRules: {},
    };
    handleProtectedChange({
      ...editingEvent,
      sportGroup: newGroup,
      sportId: newSportId,
      sportName: newSportName,
      sportRules: newSportRules,
      setsCount: defaultRules.setsCount,
      gamesPerSet: defaultRules.gamesPerSet,
      config: {
        ...editingEvent.config,
        sportType: newSportId,
        sets: defaultRules.setsCount,
        gamesPerSet: defaultRules.gamesPerSet,
        noAd: defaultRules.noAd,
        tieBreak: defaultRules.tieBreak,
        tieBreakAt: defaultRules.tieBreakAt,
        tieBreakPoints: defaultRules.tieBreakPoints,
        tieBreakWinByTwo: defaultRules.tieBreakWinByTwo,
        switchSidesOdd: defaultRules.switchSidesOdd,
        pickleballScoringMode: defaultRules.pickleballScoringMode,
      } as any,
    });
  };

  const handleSportIdChange = (newSportId: string) => {
    const sportObj = allSports.find((s) => s.id === newSportId);
    const defaultRules = getDefaultRulesForSport(newSportId);
    const newSportRules: EventSportRules = {
      defaultRules,
      customPhasesEnabled: false,
      phaseRules: {},
    };
    handleProtectedChange({
      ...editingEvent,
      sportId: newSportId,
      sportName: sportObj?.name || '',
      sportGroup: sportObj?.group || currentSportGroup,
      sportRules: newSportRules,
      setsCount: defaultRules.setsCount,
      gamesPerSet: defaultRules.gamesPerSet,
      config: {
        ...editingEvent.config,
        sportType: newSportId,
        sets: defaultRules.setsCount,
        gamesPerSet: defaultRules.gamesPerSet,
        noAd: defaultRules.noAd,
        tieBreak: defaultRules.tieBreak,
        tieBreakAt: defaultRules.tieBreakAt,
        tieBreakPoints: defaultRules.tieBreakPoints,
        tieBreakWinByTwo: defaultRules.tieBreakWinByTwo,
        switchSidesOdd: defaultRules.switchSidesOdd,
        pickleballScoringMode: defaultRules.pickleballScoringMode,
      } as any,
    });
  };

  const handleSportRulesChange = (rules: EventSportRules) => {
    handleProtectedChange({
      ...editingEvent,
      sportRules: rules,
      setsCount: rules.defaultRules.setsCount,
      gamesPerSet: rules.defaultRules.gamesPerSet,
      config: {
        ...editingEvent.config,
        sportType: editingEvent.sportId || editingEvent.config?.sportType || 'beach-tennis',
        sets: rules.defaultRules.setsCount,
        gamesPerSet: rules.defaultRules.gamesPerSet,
        noAd: rules.defaultRules.noAd,
        tieBreak: rules.defaultRules.tieBreak,
        tieBreakAt: rules.defaultRules.tieBreakAt,
        tieBreakPoints: rules.defaultRules.tieBreakPoints,
        tieBreakWinByTwo: rules.defaultRules.tieBreakWinByTwo,
        switchSidesOdd: rules.defaultRules.switchSidesOdd,
        pickleballScoringMode: rules.defaultRules.pickleballScoringMode,
      } as any,
    });
  };

  // Handler para campos de tempo de quadra — não bloqueado pelo modo somente-leitura de inscrição
  const handleSportTimingsChange = (warmupMinutes: number, matchMinutes: number) => {
    onChangeEditingEvent({
      ...editingEvent,
      sportRules: {
        ...(editingEvent.sportRules ?? { defaultRules: {} as any, customPhasesEnabled: false, phaseRules: {} }),
        warmupMinutes,
        matchMinutes,
      },
    });
  };
  const [organizerStatus, setOrganizerStatus] = useState<{
    loading: boolean;
    connected?: boolean;
    userId?: string;
    checkedEmail?: string;
  }>({ loading: false });

  // ── Permissões ───────────────────────────────────────────────────────────────
  // Blocos 1 (Evento), 2 (Configurações), Co-administradores, Juízes e Valores são exclusivos do admin global
  const isGlobalAdmin = adminEmail === 'celsomramalho@gmail.com';
  const isAdminOnlyDisabled = !isGlobalAdmin || isReadOnlyRegistration;
  const predictorSettings = resolveSharedSuper8PredictorSettings(editingEvent.super8PredictorSettings);
  const updatePredictorSettings = (patch: Partial<Super8PredictorSettings>) => {
    if (!isGlobalAdmin || isReadOnlyRegistration) return;
    onChangeEditingEvent({
      ...editingEvent,
      super8PredictorSettings: {
        ...predictorSettings,
        ...patch,
        ...(patch.winningScoreWeights && { winningScoreWeights: { ...predictorSettings.winningScoreWeights, ...patch.winningScoreWeights } }),
      },
    });
  };
  const teamFormationMode = resolveTeamFormationMode(editingEvent);

  // ── Estado das seções: inicialmente fechados (ou abre apenas o initialBlock) ─
  const [openSections, setOpenSections] = useState({
    evento: initialBlock === 'evento',
    configuracoes: initialBlock === 'configuracoes',
    sorteios: initialBlock === 'sorteios',
    motorPreditivo: initialBlock === 'motorPreditivo',
    coadministradores: initialBlock === 'coadministradores',
    gruposCategorias: initialBlock === 'gruposCategorias',
    juizes: initialBlock === 'juizes',
    auxiliares: initialBlock === 'auxiliares',
    valores: initialBlock === 'valores',
    informacoes: initialBlock === 'informacoes',
    localizacao: initialBlock === 'localizacao',
    datas: initialBlock === 'datas',
    esporte: initialBlock === 'esporte',
  });

  useEffect(() => {
    if (initialBlock) {
      setOpenSections({
        evento: initialBlock === 'evento',
        configuracoes: initialBlock === 'configuracoes',
        sorteios: initialBlock === 'sorteios',
        motorPreditivo: initialBlock === 'motorPreditivo',
        coadministradores: initialBlock === 'coadministradores',
        gruposCategorias: initialBlock === 'gruposCategorias',
        juizes: initialBlock === 'juizes',
        auxiliares: initialBlock === 'auxiliares',
        valores: initialBlock === 'valores',
        informacoes: initialBlock === 'informacoes',
        localizacao: initialBlock === 'localizacao',
        datas: initialBlock === 'datas',
        esporte: initialBlock === 'esporte',
      });
      setTimeout(() => {
        document.getElementById(`event-block-${initialBlock}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    }
  }, [initialBlock]);

  // Fecha menu ao clicar fora
  useEffect(() => {
    if (!isMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isMenuOpen]);

  const toggleSection = (key: keyof typeof openSections) =>
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));

  const handleSelectBlockFromMenu = (blockKey: EventConfigBlockKey) => {
    setOpenSections({
      evento: false,
      configuracoes: false,
      sorteios: false,
      motorPreditivo: false,
      coadministradores: false,
      gruposCategorias: false,
      juizes: false,
      auxiliares: false,
      valores: false,
      informacoes: false,
      localizacao: false,
      datas: false,
      esporte: false,
      [blockKey]: true,
    });
    setIsMenuOpen(false);
    setTimeout(() => {
      document.getElementById(`event-block-${blockKey}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  };

  // ── Status Mercado Pago ───────────────────────────────────────────────────────
  useEffect(() => {
    if (editingEvent.paymentType !== 'mercadopago') return;
    const targetEmail = (editingEvent.organizerEmail || adminEmail || '').trim().toLowerCase();
    if (!targetEmail) {
      setOrganizerStatus({ loading: false, connected: false, checkedEmail: '' });
      return;
    }

    setOrganizerStatus((prev) => ({ ...prev, loading: true, checkedEmail: targetEmail }));
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/mercadopago-organizer-status?email=${encodeURIComponent(targetEmail)}`);
        if (res.ok) {
          const data = await res.json();
          setOrganizerStatus({
            loading: false,
            connected: !!data.connected,
            userId: data.userId,
            checkedEmail: targetEmail,
          });
        } else {
          setOrganizerStatus({ loading: false, connected: false, checkedEmail: targetEmail });
        }
      } catch {
        setOrganizerStatus({ loading: false, connected: false, checkedEmail: targetEmail });
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [editingEvent.organizerEmail, editingEvent.paymentType, adminEmail]);

  // ── Handlers ──────────────────────────────────────────────────────────────────
  const handleProtectedChange = (updated: TournamentEvent | null) => {
    if (isReadOnlyRegistration && updated !== null) return;
    onChangeEditingEvent(updated);
  };

  const handleAddCoAdmin = (pin: string) => {
    const currentAdmins = (editingEvent.coAdminPins || []).map((p) => p.toUpperCase().trim());
    if (currentAdmins.includes(pin)) return;
    handleProtectedChange({ ...editingEvent, coAdminPins: [...currentAdmins, pin] });
  };

  const handleRemoveCoAdmin = (pin: string) => {
    handleProtectedChange({
      ...editingEvent,
      coAdminPins: (editingEvent.coAdminPins || []).filter(
        (p) => p.toUpperCase().trim() !== pin.toUpperCase().trim()
      ),
    });
  };

  const handleAddJudge = (pin: string) => {
    const currentJudges = (editingEvent.judgePins || []).map((p) => p.toUpperCase().trim());
    if (currentJudges.includes(pin)) return;
    handleProtectedChange({ ...editingEvent, judgePins: [...currentJudges, pin] });
  };

  const handleRemoveJudge = (pin: string) => {
    handleProtectedChange({
      ...editingEvent,
      judgePins: (editingEvent.judgePins || []).filter(
        (p) => p.toUpperCase().trim() !== pin.toUpperCase().trim()
      ),
    });
  };

  const handleChangeHelperPins = (nextPins: string[]) => {
    const updated = { ...editingEvent, helperPins: nextPins };
    setHelperPins(nextPins);
    if (isReadOnlyRegistration) {
      onUpdateEvent?.(updated);
    } else {
      onChangeEditingEvent(updated);
    }
  };

  // ─────────────────────────────────────────────────────────────────────────────
  return (
    <div className="bg-slate-50 p-4 rounded-[2.5rem] border border-slate-200 flex flex-col gap-3 animate-in slide-in-from-top-4">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-200 pb-3">
        <h4 className="text-sm font-black text-slate-800 tracking-tight">
          {isReadOnlyRegistration ? 'Visualizar cadastro do evento' : 'Configurar evento'}
        </h4>
        <div className="flex items-center gap-2">
          {/* Menu Dropdown de Acesso aos Blocos */}
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setIsMenuOpen((prev) => !prev)}
              className="w-10 h-10 bg-slate-100 text-slate-700 rounded-full flex items-center justify-center hover:bg-slate-200 active:scale-95 transition-all cursor-pointer"
              title="Acessar blocos do evento"
            >
              <Menu size={18} />
            </button>
            {isMenuOpen && (
              <div className="absolute right-0 top-12 w-56 bg-white rounded-2xl shadow-xl border border-slate-200 py-2 z-50 animate-in fade-in zoom-in-95">
                <div className="px-3 py-1.5 border-b border-slate-100 mb-1">
                  <p className="text-[10px] font-black text-slate-400 tracking-wider">Acessar bloco</p>
                </div>
                {EVENT_CONFIG_BLOCKS.map((block) => {
                  const BlockIcon = block.icon;
                  return (
                    <button
                      key={block.key}
                      type="button"
                      onClick={() => handleSelectBlockFromMenu(block.key)}
                      className="w-full flex items-center justify-between px-3.5 py-2.5 text-left hover:bg-slate-50 active:bg-slate-100 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5">
                        <BlockIcon size={16} className="text-slate-500 shrink-0" />
                        <span className="text-xs font-black text-slate-700">{block.label}</span>
                      </div>
                      {block.isAdminOnly && (
                        <span className="text-[9px] bg-amber-100 text-amber-700 font-black px-1.5 py-0.5 rounded-full">
                          Admin
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            onClick={onClose}
            className="w-10 h-10 bg-slate-100 text-slate-700 rounded-full flex items-center justify-center hover:bg-slate-200 active:scale-95 transition-all cursor-pointer"
            title="Recolher configuração"
          >
            <X size={18} />
          </button>
        </div>
      </div>

      {/* Ações de Backup e Restauração */}
      {(canManageEventHelpers || canRestoreEventBackup || canManageEventAdmins || isGlobalAdmin) && (
        <div className={`grid gap-2 pt-0.5 pb-1 ${canManageEventHelpers && (canRestoreEventBackup || canManageEventAdmins || isGlobalAdmin) ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {canManageEventHelpers && (
            <button
              type="button"
              onClick={handleExportBackup}
              disabled={isExportingBackup || isRestoringBackup}
              className="w-full flex items-center justify-center gap-2 bg-violet-50 hover:bg-violet-100 text-violet-800 border border-violet-200 font-black text-xs px-3 py-2.5 rounded-xl transition-all disabled:opacity-60 cursor-pointer whitespace-nowrap"
              title="Exportar backup completo do evento (JSON)"
            >
              {isExportingBackup ? (
                <Loader2 className="animate-spin text-amber-500" size={14} />
              ) : (
                <Download size={14} className="text-violet-700 shrink-0" />
              )}
              <span className="truncate">Fazer backup</span>
            </button>
          )}

          {(canManageEventAdmins || isGlobalAdmin || canRestoreEventBackup) && (
            <button
              type="button"
              onClick={handleRestoreBackup}
              disabled={isExportingBackup || isRestoringBackup}
            className="w-full flex items-center justify-center gap-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-black text-xs px-3 py-2.5 rounded-xl transition-all disabled:opacity-60 cursor-pointer whitespace-nowrap"
              title="Restaurar backup do evento a partir de arquivo JSON (somente administrador)"
            >
              {isRestoringBackup ? (
                <Loader2 className="animate-spin text-blue-500" size={14} />
              ) : (
              <Upload size={14} className="text-amber-700 shrink-0" />
              )}
              <span className="truncate">Restaurar backup</span>
            </button>
          )}
        </div>
      )}

      {!isReadOnlyRegistration && (
        <div className="grid grid-cols-1 gap-2 pb-1 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => void handleExportActivities()}
            disabled={isExportingActivities || isExportingRegistrationData}
            className="w-full flex items-center justify-center gap-2 bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 font-black text-xs px-3 py-2.5 rounded-xl transition-all disabled:opacity-60 cursor-pointer whitespace-nowrap"
            title="Baixa uma planilha Excel com todas as atividades registradas nas inscrições deste evento"
          >
            {isExportingActivities ? <Loader2 size={14} className="animate-spin" /> : <FileSpreadsheet size={14} />}
            <span>{isExportingActivities ? 'Preparando atividades...' : 'Exportar atividades'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportRegistrationData()}
            disabled={isExportingRegistrationData || isExportingActivities}
            className="w-full flex items-center justify-center gap-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-black text-xs px-3 py-2.5 rounded-xl transition-all disabled:opacity-60 cursor-pointer whitespace-nowrap"
            title="Exporta inscritos, categorias e data, hora e valor dos comprovantes, sem incluir os arquivos"
          >
            {isExportingRegistrationData ? <Loader2 size={14} className="animate-spin" /> : <FileSpreadsheet size={14} />}
            <span>{isExportingRegistrationData ? 'Preparando inscritos...' : 'Exportar inscritos'}</span>
          </button>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════ */}
      {/* 1. EVENTO — somente admin global                                      */}
      {/* ══════════════════════════════════════════════════════════════════════ */}
      <FormBlock
        id="event-block-evento"
        title="Evento"
        icon={Trophy}
        isOpen={openSections.evento}
        onToggle={() => toggleSection('evento')}
        isAdminOnly
      >
        {/* Evento ativo */}
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-2">
          <Toggle
            id="event-active"
            label="Evento ativo"
            checked={editingEvent.active}
            disabled={isAdminOnlyDisabled}
            onChange={(checked) => handleProtectedChange({ ...editingEvent, active: checked })}
          />
        </div>

        {/* Nome do evento */}
        <div className="space-y-1">
          <label className="text-[10px] font-black text-slate-400 ml-1">Nome do evento</label>
          <input
            type="text"
            value={editingEvent.name}
            disabled={isAdminOnlyDisabled}
            onChange={(e) => handleProtectedChange({ ...editingEvent, name: e.target.value })}
            placeholder="Nome do evento"
            className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-4 font-black text-sm outline-none"
          />
        </div>

        {/* PIN */}
        <div className="space-y-1">
          <label className="text-[10px] font-black text-slate-400 ml-1">Pin exclusivo (ex: CarmoFev26)</label>
          <input
            type="text"
            value={editingEvent.pin}
            disabled={isAdminOnlyDisabled}
            onChange={(e) => handleProtectedChange({ ...editingEvent, pin: e.target.value })}
            placeholder="Pin do evento"
            className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-4 font-black text-sm outline-none"
          />
        </div>

        {/* Status */}
        <div className="space-y-1">
          <label className="text-[10px] font-black text-slate-400 ml-1">Status</label>
          <select
            value={editingEvent.eventStatus || 'Em configuração'}
            disabled={isAdminOnlyDisabled}
            onChange={(e) =>
              handleProtectedChange({ ...editingEvent, eventStatus: e.target.value as EventStatusOption })
            }
            className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-3 font-black text-xs outline-none cursor-pointer text-slate-700"
          >
            {EVENT_STATUS_OPTIONS.map((option) => (
              <option key={option} value={option}>{option}</option>
            ))}
          </select>
        </div>
      </FormBlock>

      <FormBlock
        id="event-block-gruposCategorias"
        title="Grupos de categorias"
        icon={Layers}
        isOpen={openSections.gruposCategorias}
        onToggle={() => toggleSection('gruposCategorias')}
        isAdminOnly
      >
        <CategoryGroupsEditor
          groups={editingEvent.categoryGroups || []}
          categories={editingEvent.categories || []}
          disabled={isReadOnlyRegistration}
          onChange={(categoryGroups, categories) => handleProtectedChange({ ...editingEvent, categoryGroups, categories })}
        />
      </FormBlock>

      <FormBlock
        id="event-block-motorPreditivo"
        title="Motor preditivo"
        icon={Sparkles}
        isOpen={openSections.motorPreditivo}
        onToggle={() => toggleSection('motorPreditivo')}
        isAdminOnly
      >
        <div className="space-y-3">
          <p className="text-xs leading-relaxed text-slate-600">Parâmetros comuns às previsões de Super 8. A penalidade entre parceiros só é usada nas duplas não fixas.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {([
              ['initialMu', 'Skill inicial (μ)', 0.1],
              ['initialSigma', 'Incerteza inicial (σ)', 0.001],
              ['beta', 'β · incerteza de desempenho', 0.001],
              ['tau', 'τ · variação entre partidas', 0.001],
              ['simulations', 'Simulações de pódio', 1],
              ['weakPartnerPenalty', 'Penalidade por diferença entre parceiros', 0.01],
            ] as const).map(([key, label, step]) => (
              <label key={key} className="space-y-1">
                <span className="ml-1 text-[10px] font-black text-slate-500">{label}</span>
                <PredictorNumberInput step={step} min={key === 'simulations' ? 100 : 0} max={key === 'simulations' ? 20_000 : undefined} value={predictorSettings[key]} disabled={isAdminOnlyDisabled} className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700 disabled:bg-slate-100 disabled:text-slate-500" onCommit={(value) => updatePredictorSettings({ [key]: value })} />
              </label>
            ))}
          </div>
          <div className="rounded-2xl border border-sky-100 bg-sky-50/60 p-3">
            <p className="text-xs font-black text-sky-800">Pesos dos placares vencedores</p>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-600">Frequências relativas usadas nas simulações. A soma do jogo permanece 7.</p>
            <div className="mt-3 grid grid-cols-4 gap-2">
              {([4, 5, 6, 7] as const).map((score) => (
                <label key={score} className="space-y-1 text-center">
                  <span className="block text-[10px] font-black text-slate-500">{score} games</span>
                  <PredictorNumberInput min={0} step={1} value={predictorSettings.winningScoreWeights[score]} disabled={isAdminOnlyDisabled} onCommit={(value) => updatePredictorSettings({ winningScoreWeights: { ...predictorSettings.winningScoreWeights, [score]: value } })} className="h-9 w-full rounded-lg border border-sky-100 bg-white px-2 text-center text-xs font-bold text-slate-700 disabled:bg-slate-100" />
                </label>
              ))}
            </div>
          </div>
        </div>
      </FormBlock>

      {/* ══════════════════════════════════════════════════════════════════════ */}
      {/* 2. CONFIGURAÇÕES — somente admin global                               */}
      {/* ══════════════════════════════════════════════════════════════════════ */}
      <FormBlock
        id="event-block-configuracoes"
        title="Configurações"
        icon={Settings}
        isOpen={openSections.configuracoes}
        onToggle={() => toggleSection('configuracoes')}
        isAdminOnly
      >
        {/* Tipo de evento */}
        <div className="space-y-1">
          <label className="text-[10px] font-black text-slate-400 ml-1">Tipo de evento</label>
          <select
            value={editingEvent.eventType || (isRankingEvent(editingEvent) ? 'Ranking' : 'Chave mata-mata')}
            disabled={isAdminOnlyDisabled}
            onChange={(e) =>
              handleProtectedChange({ ...editingEvent, eventType: e.target.value as EventTypeOption })
            }
            className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-3 font-black text-xs outline-none cursor-pointer text-slate-700"
          >
            {EVENT_TYPE_OPTIONS.map((option) => (
              <option key={option} value={option}>{option}</option>
            ))}
          </select>
        </div>

        {/* Config Ranking - condicional exclusivo se for do tipo Ranking */}
        {(editingEvent.eventType ? editingEvent.eventType === 'Ranking' : isRankingEvent(editingEvent)) && (
          <div className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
            <div className="space-y-1">
              <label className="text-[10px] font-black text-emerald-700 ml-1">Quantas partidas por time</label>
              <SteppedNumberInput
                min={1}
                value={editingEvent.rankingMatchesPerTeam ?? ''}
                disabled={isAdminOnlyDisabled}
                onChange={(rawValue) => {
                  const value = rawValue ? Math.max(1, Math.floor(Number(rawValue) || 1)) : undefined;
                  handleProtectedChange({ ...editingEvent, rankingMatchesPerTeam: value });
                }}
                placeholder="Sem limite"
                className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-emerald-200 rounded-xl px-4 font-black text-sm outline-none"
              />
            </div>
            <div className="rounded-xl border border-emerald-200 bg-white px-4 py-3">
              <p className="text-[10px] font-black text-emerald-700">Pontuação do ranking</p>
              <p className="text-xs font-bold text-slate-600 mt-1">
                Vitória = 5 pts + 1 ponto para o saldo de games da partida. Derrota = 2 pts.
              </p>
            </div>
          </div>
        )}

        {/* Config Super 8 Duplas */}
        {isSuper8DuplasEvent(editingEvent) && (
          <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
            <div className="space-y-1">
              <label className="text-[10px] font-black text-amber-700 ml-1">Grupos por chave</label>
              <SteppedNumberInput
                min={1}
                max={8}
                value={editingEvent.groupsPerBracket ?? 2}
                disabled={isAdminOnlyDisabled}
                onChange={(rawValue) => {
                  const value = Math.max(1, Math.min(8, Number(rawValue) || 2));
                  handleProtectedChange({ ...editingEvent, groupsPerBracket: value });
                }}
                placeholder="2"
                className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-amber-200 rounded-xl px-4 font-black text-sm outline-none"
              />
            </div>
            <div className="rounded-xl border border-amber-200 bg-white px-4 py-3 space-y-1">
              <p className="text-[10px] font-black text-amber-700">Estrutura dos grupos</p>
              <p className="text-xs font-bold text-slate-600">
                {(() => {
                  const g = editingEvent.groupsPerBracket ?? 2;
                  const groupsA = Array.from({ length: g }, (_, i) => `A${i + 1}`).join(', ');
                  const groupsB = Array.from({ length: g }, (_, i) => `B${i + 1}`).join(', ');
                  return `Chave A: ${groupsA} · Chave B: ${groupsB} · ${g * 2} grupos · ${g * 2 * 4} jogadores`;
                })()}
              </p>
              <p className="text-[10px] text-slate-500">
                1° e 2° de cada grupo → Chave Ouro · 3° e 4° → Chave Prata
              </p>
            </div>
          </div>
        )}

        {/* Separador: Inscrição */}
        <p className="text-[10px] font-black text-slate-400 tracking-wider pt-1 border-t border-slate-100">Inscrição</p>

        {/* Tipo inscrição + Tipo pagamento */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[10px] font-black text-slate-400 ml-1">Tipo inscrição</label>
            <select
              value={editingEvent.registrationType || 'App'}
              disabled={isAdminOnlyDisabled}
              onChange={(e) =>
                handleProtectedChange({ ...editingEvent, registrationType: e.target.value as EventRegistrationTypeOption })
              }
              className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-3 font-black text-xs outline-none cursor-pointer text-slate-700"
            >
              {EVENT_REGISTRATION_TYPE_OPTIONS.map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-black text-slate-400 ml-1">Tipo pagamento</label>
            <select
              value={editingEvent.paymentType || 'manual'}
              disabled={isAdminOnlyDisabled}
              onChange={(e) =>
                handleProtectedChange({ ...editingEvent, paymentType: e.target.value as EventPaymentTypeOption })
              }
              className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-3 font-black text-xs outline-none cursor-pointer text-slate-700"
            >
              {EVENT_PAYMENT_TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Taxa da Plataforma */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-[10px] font-black text-slate-400 ml-1">Taxa da plataforma (%)</label>
            <span className="text-[10px] font-black text-sky-700">
              {editingEvent.marketplaceFeePercent ?? 10}% de comissão
            </span>
          </div>
          <SteppedNumberInput
            min={0}
            max={100}
            step={0.5}
            value={editingEvent.marketplaceFeePercent ?? 10}
            disabled={isAdminOnlyDisabled}
            onChange={(rawValue) => {
              const val = rawValue === '' ? 10 : Math.max(0, Math.min(100, Number(rawValue)));
              handleProtectedChange({ ...editingEvent, marketplaceFeePercent: val });
            }}
            className="w-full h-11 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-4 font-bold text-xs outline-none focus:border-sky-400"
          />
          <p className="text-[10px] text-slate-500 leading-relaxed">
            Exemplo: em uma inscrição de R$ 100,00, R${' '}
            {(100 * ((editingEvent.marketplaceFeePercent ?? 10) / 100)).toFixed(2)} fica com você
            (plataforma) e R${' '}
            {(100 * (1 - (editingEvent.marketplaceFeePercent ?? 10) / 100)).toFixed(2)} vai direto
            para a conta do organizador.
          </p>
        </div>

        {/* Resumo de valores */}
        <div className="grid grid-cols-2 gap-3 p-3.5 bg-slate-50/80 border border-slate-200 rounded-2xl">
          <div className="space-y-0.5">
            <span className="text-[10px] font-black text-slate-400 block">
              Valor devido do evento
            </span>
            <p className="text-sm font-black text-slate-800">
              R$ {eventFeeStats.totalDue.toFixed(2)}
            </p>
          </div>
          <div className="space-y-0.5">
            <span className="text-[10px] font-black text-sky-700 block">
              Valor plataforma
            </span>
            <p className="text-sm font-black text-sky-700">
              R$ {eventFeeStats.platformFeeAmount.toFixed(2)}
            </p>
          </div>
        </div>

        {/* Mercado Pago */}
        {editingEvent.paymentType === 'mercadopago' && (
          <div className="space-y-4 rounded-2xl border border-sky-200 bg-sky-50/50 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-sky-900 flex items-center gap-1.5">
                ⚡ Mercado Pago Split &amp; Marketplace
              </span>
              <span className="text-[10px] bg-sky-100 text-sky-700 font-bold px-2 py-0.5 rounded-full">
                Pix automático
              </span>
            </div>

            {/* Organizador */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-black text-slate-600 ml-1">
                  E-mail do organizador (recebedor principal)
                </label>
                {adminEmail && (!editingEvent.organizerEmail || editingEvent.organizerEmail !== adminEmail) && (
                  <button
                    type="button"
                    onClick={() => handleProtectedChange({ ...editingEvent, organizerEmail: adminEmail })}
                    className="text-[10px] font-bold text-sky-600 hover:text-sky-800 underline cursor-pointer"
                  >
                    Usar meu e-mail
                  </button>
                )}
              </div>
              <input
                type="email"
                value={editingEvent.organizerEmail ?? ''}
                disabled={isAdminOnlyDisabled}
                onChange={(e) =>
                  handleProtectedChange({ ...editingEvent, organizerEmail: e.target.value.toLowerCase().trim() })
                }
                placeholder={adminEmail || 'organizador@email.com'}
                className="w-full h-11 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-4 font-bold text-xs outline-none focus:border-sky-400"
              />

              {/* Status do Organizador */}
              <div className="pt-1">
                {organizerStatus.loading ? (
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 font-medium">
                    <Loader2 size={13} className="animate-spin" />
                    <span>Verificando conexão Mercado Pago...</span>
                  </div>
                ) : organizerStatus.connected ? (
                  <div className="flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded-xl p-2.5 text-xs text-emerald-800 font-bold">
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
                      <span>Conta Mercado Pago conectada</span>
                      {organizerStatus.userId && (
                        <span className="text-[10px] font-normal text-emerald-600">
                          (ID: {organizerStatus.userId})
                        </span>
                      )}
                    </div>
                    <a
                      href={`/api/mercadopago-oauth-start?adminEmail=${encodeURIComponent(
                        editingEvent.organizerEmail || adminEmail || ''
                      )}`}
                      className="text-[10px] text-emerald-700 underline font-bold"
                      title="Reconectar ou trocar conta"
                    >
                      Reconectar
                    </a>
                  </div>
                ) : (editingEvent.organizerEmail || '').trim().toLowerCase() ===
                    (adminEmail || '').trim().toLowerCase() && editingEvent.organizerEmail ? null : (
                  <div className="space-y-2 bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 font-bold">
                    <div className="flex items-center gap-1.5">
                      <AlertTriangle size={15} className="text-amber-600 shrink-0" />
                      <span>Organizador ainda não conectou o Mercado Pago</span>
                    </div>
                    <p className="text-[11px] font-medium text-amber-800 leading-relaxed">
                      Para que o dinheiro das inscrições caia direto na conta do organizador com o split da sua
                      taxa, é necessário autorizar a conexão uma única vez.
                    </p>
                    <a
                      href={`/api/mercadopago-oauth-start?adminEmail=${encodeURIComponent(
                        editingEvent.organizerEmail || adminEmail || ''
                      )}`}
                      className="inline-flex items-center justify-center gap-2 w-full py-2.5 bg-sky-500 hover:bg-sky-600 active:scale-95 text-white font-black text-xs rounded-xl shadow transition-all"
                    >
                      <ExternalLink size={14} />
                      Conectar Mercado Pago deste organizador
                    </a>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Pix Estático + Comprovante Obrigatório — apenas para pagamento manual */}
        {editingEvent.paymentType !== 'mercadopago' && (
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
            {/* Toggle: Comprovante obrigatório */}
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <p className="text-xs font-black text-slate-700">Comprovante obrigatório</p>
                <p className="text-[10px] font-bold text-slate-400 leading-relaxed">
                  Exige que o atleta anexe o comprovante para finalizar a inscrição.
                </p>
              </div>
              <Toggle
                id="requiresReceipt"
                checked={editingEvent.requiresReceipt !== false}
                disabled={isAdminOnlyDisabled}
                onChange={(val) =>
                  handleProtectedChange({ ...editingEvent, requiresReceipt: val })
                }
              />
            </div>

            {/* Separador */}
            <div className="border-t border-slate-200" />

            {/* Dados Pix Estático */}
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <KeyRound size={13} className="text-emerald-600" />
                <p className="text-xs font-black text-slate-700">Dados para Pix Estático</p>
                <span className="text-[10px] font-bold text-slate-400">(opcional)</span>
              </div>
              <p className="text-[10px] font-bold text-slate-400 leading-relaxed">
                Quando preenchidos, o atleta verá o botão&nbsp;<strong>"Copiar Código Pix"</strong>&nbsp;na etapa de pagamento.
              </p>
            </div>

            {/* Chave Pix */}
            <div className="space-y-1">
              <label className="text-[10px] font-black text-slate-500 ml-1">
                Chave Pix (CPF, e-mail, telefone ou chave aleatória)
              </label>
              <input
                type="text"
                value={editingEvent.pixKey ?? ''}
                disabled={isAdminOnlyDisabled}
                onChange={(e) =>
                  handleProtectedChange({ ...editingEvent, pixKey: e.target.value.trim() })
                }
                placeholder="ex: organizador@email.com"
                className="w-full h-11 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-4 font-bold text-xs outline-none focus:border-emerald-400"
              />
            </div>

            {/* Nome do recebedor + Cidade lado a lado */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <div className="flex items-center justify-between ml-1">
                  <label className="text-[10px] font-black text-slate-500">
                    Nome do recebedor
                  </label>
                  <span className="text-[9px] font-bold text-slate-400">
                    {(editingEvent.pixReceiverName ?? '').length}/25
                  </span>
                </div>
                <input
                  type="text"
                  value={editingEvent.pixReceiverName ?? ''}
                  disabled={isAdminOnlyDisabled}
                  maxLength={25}
                  onChange={(e) =>
                    handleProtectedChange({ ...editingEvent, pixReceiverName: e.target.value.toUpperCase() })
                  }
                  placeholder="ex: JOAO SILVA"
                  className="w-full h-11 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-4 font-bold text-xs outline-none focus:border-emerald-400 uppercase"
                />
                <p className="text-[9px] text-slate-400 font-bold ml-1">Sem acentos, máx 25</p>
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between ml-1">
                  <label className="text-[10px] font-black text-slate-500">
                    Cidade
                  </label>
                  <span className="text-[9px] font-bold text-slate-400">
                    {(editingEvent.pixCity ?? '').length}/15
                  </span>
                </div>
                <input
                  type="text"
                  value={editingEvent.pixCity ?? ''}
                  disabled={isAdminOnlyDisabled}
                  maxLength={15}
                  onChange={(e) =>
                    handleProtectedChange({ ...editingEvent, pixCity: e.target.value.toUpperCase() })
                  }
                  placeholder="ex: SAO PAULO"
                  className="w-full h-11 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-4 font-bold text-xs outline-none focus:border-emerald-400 uppercase"
                />
                <p className="text-[9px] text-slate-400 font-bold ml-1">Sem acentos, máx 15</p>
              </div>
            </div>
          </div>
        )}

        {/* Desempate técnico */}
        <div className="space-y-1">
          <label className="text-[10px] font-black text-slate-400 ml-1">Desempate técnico</label>
          <select
            value={editingEvent.technicalTieBreak || 'Rank compartilhado'}
            disabled={isAdminOnlyDisabled}
            onChange={(e) =>
              handleProtectedChange({ ...editingEvent, technicalTieBreak: e.target.value as TechnicalTieBreakOption })
            }
            className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-3 font-black text-xs outline-none cursor-pointer text-slate-700"
          >
            {TECHNICAL_TIE_BREAK_OPTIONS.map((option) => (
              <option key={option} value={option}>{option}</option>
            ))}
          </select>
          <p className="text-[10px] text-slate-500 ml-1">
            {editingEvent.technicalTieBreak === 'Alfabético'
              ? 'Em caso de empate em todos os critérios, desempata pela ordem alfabética do nome.'
              : editingEvent.technicalTieBreak === 'Sorteio'
              ? 'Em caso de empate em todos os critérios, a comissão aponta o ganhador do sorteio manual.'
              : 'Em caso de empate em todos os critérios, os atletas compartilham a mesma posição.'}
          </p>
        </div>

        {/* Separador: Times */}
        <p className="text-[10px] font-black text-slate-400 tracking-wider pt-1 border-t border-slate-100">Times &amp; sorteios</p>

        {/* Formação times */}
        <div className="space-y-1">
          <label className="text-[10px] font-black text-slate-400 ml-1">Formação times</label>
          <select
            value={editingEvent.teamDrawType || 'Manual'}
            disabled={isAdminOnlyDisabled}
            onChange={(e) =>
              handleProtectedChange({ ...editingEvent, teamDrawType: e.target.value as TeamDrawTypeOption })
            }
            className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-3 font-black text-xs outline-none cursor-pointer text-slate-700"
          >
            {TEAM_DRAW_TYPE_OPTIONS.map((option) => (
              <option key={option} value={option}>{option}</option>
            ))}
          </select>
        </div>

        {/* Sorteio das chaves + partidas */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[10px] font-black text-slate-400 ml-1">Sorteio das chaves</label>
            <select
              value={editingEvent.bracketDrawType || 'Manual'}
              disabled={isAdminOnlyDisabled}
              onChange={(e) =>
                handleProtectedChange({ ...editingEvent, bracketDrawType: e.target.value as DrawTypeOption })
              }
              className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-3 font-black text-xs outline-none cursor-pointer text-slate-700"
            >
              {DRAW_TYPE_OPTIONS.map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-black text-slate-400 ml-1">Sorteio das partidas</label>
            <select
              value={editingEvent.matchDrawType || 'Manual'}
              disabled={isAdminOnlyDisabled}
              onChange={(e) =>
                handleProtectedChange({ ...editingEvent, matchDrawType: e.target.value as DrawTypeOption })
              }
              className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-3 font-black text-xs outline-none cursor-pointer text-slate-700"
            >
              {DRAW_TYPE_OPTIONS.map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Permissões */}
        <div className="grid grid-cols-1 gap-3">
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-2">
            <label htmlFor="event-team-formation-mode" className="mb-1 block text-xs font-black text-slate-700">Usuário forma time</label>
            <select
              id="event-team-formation-mode"
              value={teamFormationMode}
              disabled={isAdminOnlyDisabled}
              onChange={(changeEvent) => {
                const mode = changeEvent.target.value as TeamFormationMode;
                handleProtectedChange({
                  ...editingEvent,
                  teamFormationMode: mode,
                  // Mantém compatibilidade com versões antigas do app.
                  allowUserTeamFormation: mode !== 'none',
                });
              }}
              className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 outline-none focus:border-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-100"
            >
              <option value="none">Não permitir</option>
              <option value="registration">Somente na inscrição</option>
              <option value="event">Durante o evento</option>
              <option value="registration_and_event">Na inscrição e durante o evento (atual)</option>
            </select>
            <p className="mt-1 text-[10px] font-semibold text-slate-400">A opção de inscrição também respeita a dupla fixa da categoria.</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-2">
            <Toggle
              id="event-allow-user-score-entry"
              label="Usuário lança placar"
              checked={editingEvent.allowUserScoreEntry === true}
              disabled={isAdminOnlyDisabled}
              onChange={(checked) =>
                handleProtectedChange({ ...editingEvent, allowUserScoreEntry: checked })
              }
            />
          </div>
          {isSimplifiedRegistrationEvent(editingEvent) && (
            <div className="rounded-xl border border-slate-200 bg-white px-4 py-2">
              <Toggle
                id="event-allow-user-partner-registration"
                label="Usuário inscreve parceiros"
                checked={editingEvent.allowUserPartnerRegistration === true}
                disabled={isAdminOnlyDisabled}
                onChange={(checked) =>
                  handleProtectedChange({ ...editingEvent, allowUserPartnerRegistration: checked })
                }
              />
            </div>
          )}
        </div>

        {/* Separador: Quadras */}
        <p className="text-[10px] font-black text-slate-400 tracking-wider pt-1 border-t border-slate-100">Quadras</p>

        {/* Quantidade de quadras */}
        <div className="space-y-1">
          <label className="text-[10px] font-black text-slate-400 ml-1">Quantidade de quadras</label>
          <SteppedNumberInput
            min={1}
            value={editingEvent.courtsCount ?? ''}
            disabled={isAdminOnlyDisabled}
            onChange={(rawValue) => {
              const count = rawValue ? Math.max(1, Math.floor(Number(rawValue) || 1)) : undefined;
              const currentNames = editingEvent.courtNames || [];
              const newNames =
                count && count > 0
                  ? Array.from({ length: count }, (_, i) => currentNames[i] || `Quadra ${i + 1}`)
                  : [];
              handleProtectedChange({ ...editingEvent, courtsCount: count, courtNames: newNames });
            }}
            placeholder="ex: 4"
            className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-4 font-black text-sm outline-none"
          />
        </div>

        {editingEvent.courtsCount && editingEvent.courtsCount > 0 ? (
          <div className="space-y-2 bg-slate-100 p-3 rounded-2xl border border-slate-200">
            <label className="text-[10px] font-black text-slate-500 tracking-wider block ml-1">
              Nomes das quadras
            </label>
            <div className="grid grid-cols-1 gap-2">
              {Array.from({ length: editingEvent.courtsCount }).map((_, index) => {
                const currentNames = editingEvent.courtNames || [];
                const val =
                  currentNames[index] !== undefined ? currentNames[index] : `Quadra ${index + 1}`;
                return (
                  <div key={index} className="flex items-center gap-2">
                    <span className="text-[11px] font-black text-slate-400 w-16 text-right shrink-0">
                      Quadra {index + 1}:
                    </span>
                    <input
                      type="text"
                      value={val}
                      disabled={isAdminOnlyDisabled}
                      onChange={(e) => {
                        const updated = [...currentNames];
                        updated[index] = e.target.value;
                        handleProtectedChange({ ...editingEvent, courtNames: updated });
                      }}
                      className="flex-1 h-9 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-lg px-3 font-bold text-xs outline-none"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        <div className="space-y-1">
          <label className="text-[10px] font-black text-slate-400 ml-1">
            Exibir quantas partidas por quadra
          </label>
          <SteppedNumberInput
            min={1}
            step={1}
            value={editingEvent.queueMatchesPerCourt ?? 4}
            disabled={isAdminOnlyDisabled}
            onChange={(rawValue) => {
              const value = rawValue === '' ? undefined : Math.max(1, Math.floor(Number(rawValue)));
              handleProtectedChange({ ...editingEvent, queueMatchesPerCourt: value });
            }}
            className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-4 font-black text-sm outline-none"
          />
          <p className="ml-1 text-[10px] font-semibold text-slate-400">
            Padrão: 4 partidas por quadra disponível.
          </p>
        </div>
      </FormBlock>

      {/* ══════════════════════════════════════════════════════════════════════ */}
      {/* CO-ADMINISTRADORES — somente admin global                             */}
      {/* ══════════════════════════════════════════════════════════════════════ */}
      <FormBlock
        id="event-block-coadministradores"
        title="Co-administradores"
        icon={ShieldCheck}
        isOpen={openSections.coadministradores}
        onToggle={() => toggleSection('coadministradores')}
        isAdminOnly
      >
        <EventCoAdminsManager
          coAdminPins={editingEvent.coAdminPins || []}
          coAdminNamesByPin={coAdminNamesByPin}
          canManageEventAdmins={canManageEventAdmins}
          isReadOnlyRegistration={isReadOnlyRegistration}
          onAddCoAdmin={handleAddCoAdmin}
          onRemoveCoAdmin={handleRemoveCoAdmin}
        />
      </FormBlock>

      {/* ══════════════════════════════════════════════════════════════════════ */}
      {/* 3. VALORES — somente admin global                                     */}
      {/* ══════════════════════════════════════════════════════════════════════ */}
      <FormBlock
        id="event-block-valores"
        title="Valores"
        icon={DollarSign}
        isOpen={openSections.valores}
        onToggle={() => toggleSection('valores')}
        isAdminOnly
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[10px] font-black text-slate-400 ml-1">Valor inscrição (R$)</label>
            <SteppedNumberInput
              step={0.01}
              min={0}
              disabled={isAdminOnlyDisabled}
              value={editingEvent.registrationFee ?? ''}
              onChange={(rawValue) =>
                handleProtectedChange({
                  ...editingEvent,
                  registrationFee: rawValue ? Math.max(0, Number(rawValue)) : undefined,
                })
              }
              placeholder="0,00"
              className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-3 font-black text-xs outline-none"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-black text-slate-400 ml-1">Valor categoria extra (R$)</label>
            <SteppedNumberInput
              step={0.01}
              min={0}
              disabled={isAdminOnlyDisabled}
              value={editingEvent.extraCategoryFee ?? ''}
              onChange={(rawValue) =>
                handleProtectedChange({
                  ...editingEvent,
                  extraCategoryFee: rawValue ? Math.max(0, Number(rawValue)) : undefined,
                })
              }
              placeholder="0,00"
              className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-3 font-black text-xs outline-none"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-black text-slate-400 ml-1">Cancelamento período inscrição</label>
            <select
              disabled={isAdminOnlyDisabled}
              value={editingEvent.registrationCancellationRefundPercent ?? 100}
              onChange={(e) =>
                handleProtectedChange({
                  ...editingEvent,
                  registrationCancellationRefundPercent: Number(e.target.value) as 100 | 50,
                })
              }
              className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-3 font-black text-xs outline-none"
            >
              <option value={100}>Reembolso 100%</option>
              <option value={50}>Reembolso 50%</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-black text-slate-400 ml-1">Cancelamento fora do período</label>
            <select
              disabled={isAdminOnlyDisabled}
              value={editingEvent.outsideRegistrationCancellationRefundPercent ?? 50}
              onChange={(e) =>
                handleProtectedChange({
                  ...editingEvent,
                  outsideRegistrationCancellationRefundPercent: Number(e.target.value) as 100 | 75 | 50,
                })
              }
              className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-3 font-black text-xs outline-none"
            >
              <option value={100}>Reembolso 100%</option>
              <option value={75}>Reembolso 75%</option>
              <option value={50}>Reembolso 50%</option>
            </select>
          </div>
        </div>
      </FormBlock>

      {/* ══════════════════════════════════════════════════════════════════════ */}
      {/* 4. INFORMAÇÕES — co-admin pode editar                                 */}
      {/* ══════════════════════════════════════════════════════════════════════ */}
      <FormBlock
        id="event-block-informacoes"
        title="Informações"
        icon={Info}
        isOpen={openSections.informacoes}
        onToggle={() => toggleSection('informacoes')}
      >
        {/* Banner */}
        <div className="space-y-1">
          <label className="text-[10px] font-black text-slate-400 ml-1">Banner do evento (imagem)</label>
          <div className="flex gap-3">
            {!isReadOnlyRegistration && (
              <button
                type="button"
                onClick={() => bannerInputRef.current?.click()}
                className="flex-1 h-12 bg-white border border-slate-200 rounded-xl px-4 flex items-center justify-center gap-2 font-black text-xs text-slate-500 hover:bg-slate-50 active:scale-95"
              >
                <ImageIcon size={16} /> Carregar capa
              </button>
            )}
            {editingEvent.bannerUrl ? (
              <div className="w-12 h-12 rounded-xl overflow-hidden border border-slate-200 shrink-0">
                <img src={editingEvent.bannerUrl} className="w-full h-full object-cover" alt="Banner" />
              </div>
            ) : isReadOnlyRegistration ? (
              <p className="text-xs font-bold text-slate-400 italic">Nenhuma capa anexada</p>
            ) : null}
          </div>
        </div>

        {/* Regulamento PDF */}
        <div className="space-y-1">
          <label className="text-[10px] font-black text-slate-400 ml-1">Regulamento (PDF)</label>
          {isReadOnlyRegistration ? (
            editingEvent.regulationUrl ? (
              <button
                type="button"
                onClick={() =>
                  openPdfOrUrl(
                    editingEvent.regulationUrl!,
                    editingEvent.regulationFileName || 'regulamento.pdf'
                  )
                }
                className="w-full h-12 bg-white border border-slate-200 rounded-xl px-4 flex items-center justify-center gap-2 font-black text-xs text-indigo-600 hover:underline cursor-pointer"
              >
                <FileText size={16} /> Ver regulamento ({editingEvent.regulationFileName || 'PDF'})
              </button>
            ) : (
              <div className="w-full h-12 bg-slate-100 border border-slate-200 rounded-xl px-4 flex items-center justify-center gap-2 font-black text-xs text-slate-400">
                <FileText size={16} /> Nenhum regulamento anexado
              </div>
            )
          ) : (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => regulationInputRef.current?.click()}
                className="flex-1 h-12 bg-white border border-slate-200 rounded-xl px-4 flex items-center justify-center gap-2 font-black text-xs text-slate-500 hover:bg-slate-50 cursor-pointer"
              >
                <FileText size={16} /> {editingEvent.regulationFileName || 'Carregar regulamento'}
              </button>
              {editingEvent.regulationUrl && (
                <button
                  type="button"
                  onClick={() =>
                    openPdfOrUrl(
                      editingEvent.regulationUrl!,
                      editingEvent.regulationFileName || 'regulamento.pdf'
                    )
                  }
                  className="w-12 h-12 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-center text-amber-700 hover:bg-amber-100 cursor-pointer transition-colors"
                  title="Visualizar regulamento anexado"
                >
                  <Eye size={18} />
                </button>
              )}
              <input
                ref={regulationInputRef}
                type="file"
                accept="application/pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () =>
                    handleProtectedChange({
                      ...editingEvent,
                      regulationUrl: String(reader.result),
                      regulationFileName: file.name,
                    });
                  reader.readAsDataURL(file);
                }}
              />
            </div>
          )}
        </div>

        {/* Informações do evento */}
        <div className="space-y-1">
          <label className="text-[10px] font-black text-slate-400 ml-1">Informações do evento</label>
          <textarea
            rows={5}
            value={editingEvent.information || ''}
            disabled={isReadOnlyRegistration}
            onChange={(e) => handleProtectedChange({ ...editingEvent, information: e.target.value })}
            placeholder="Orientações e informações para os participantes"
            className="w-full bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-4 py-3 font-bold text-xs outline-none resize-y"
          />
        </div>
      </FormBlock>

      {/* ══════════════════════════════════════════════════════════════════════ */}
      {/* 5. LOCALIZAÇÃO — co-admin pode editar                                 */}
      {/* ══════════════════════════════════════════════════════════════════════ */}
      <FormBlock
        id="event-block-localizacao"
        title="Localização"
        icon={MapPin}
        isOpen={openSections.localizacao}
        onToggle={() => toggleSection('localizacao')}
      >
        <div className="space-y-1">
          <label className="text-[10px] font-black text-slate-400 ml-1">Local (clube / cidade)</label>
          <input
            type="text"
            value={editingEvent.location || ''}
            disabled={isReadOnlyRegistration}
            onChange={(e) => handleProtectedChange({ ...editingEvent, location: e.target.value })}
            placeholder="ex: Clube Carmo - Belo Horizonte"
            className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-4 font-black text-sm outline-none"
          />
        </div>

        <div className="space-y-1">
          <label className="text-[10px] font-black text-slate-400 ml-1">Link do endereço (Google Maps)</label>
          <input
            type="url"
            value={editingEvent.locationMapUrl || ''}
            disabled={isReadOnlyRegistration}
            onChange={(e) => handleProtectedChange({ ...editingEvent, locationMapUrl: e.target.value })}
            placeholder="https://maps.google.com/..."
            className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-4 font-bold text-xs outline-none"
          />
        </div>
      </FormBlock>

      {/* ══════════════════════════════════════════════════════════════════════ */}
      {/* 6. DATAS — co-admin pode editar                                       */}
      {/* ══════════════════════════════════════════════════════════════════════ */}
      <FormBlock
        id="event-block-datas"
        title="Datas"
        icon={CalendarDays}
        isOpen={openSections.datas}
        onToggle={() => toggleSection('datas')}
      >
        {/* Data do Evento texto */}
        <div className="space-y-1">
          <label className="text-[10px] font-black text-slate-400 ml-1">Data do evento</label>
          <input
            type="text"
            value={editingEvent.eventDateText || ''}
            disabled={isReadOnlyRegistration}
            onChange={(e) => handleProtectedChange({ ...editingEvent, eventDateText: e.target.value })}
            placeholder="ex: 15 a 17 de março"
            className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-4 font-black text-sm outline-none"
          />
        </div>

        {/* Período de inscrição */}
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3">
          <p className="text-[10px] font-black text-slate-500 tracking-wider">Período de inscrição</p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[10px] font-black text-slate-400 ml-1">Início</label>
              <input
                type="date"
                value={editingEvent.startDate || ''}
                disabled={isReadOnlyRegistration}
                onChange={(e) => handleProtectedChange({ ...editingEvent, startDate: e.target.value })}
                className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-3 font-black text-xs outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-black text-slate-400 ml-1">Fim</label>
              <input
                type="date"
                value={editingEvent.endDate || ''}
                disabled={isReadOnlyRegistration}
                onChange={(e) => handleProtectedChange({ ...editingEvent, endDate: e.target.value })}
                className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-3 font-black text-xs outline-none"
              />
            </div>
          </div>
        </div>

        {/* Período do torneio */}
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3">
          <p className="text-[10px] font-black text-slate-500 tracking-wider">Período do torneio</p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[10px] font-black text-slate-400 ml-1">Início</label>
              <input
                type="date"
                value={editingEvent.tournamentStartDate || ''}
                disabled={isReadOnlyRegistration}
                onChange={(e) =>
                  handleProtectedChange({ ...editingEvent, tournamentStartDate: e.target.value })
                }
                className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-3 font-black text-xs outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-black text-slate-400 ml-1">Fim</label>
              <input
                type="date"
                value={editingEvent.tournamentEndDate || ''}
                disabled={isReadOnlyRegistration}
                onChange={(e) =>
                  handleProtectedChange({ ...editingEvent, tournamentEndDate: e.target.value })
                }
                className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-3 font-black text-xs outline-none"
              />
            </div>
          </div>
        </div>
      </FormBlock>

      {/* ══════════════════════════════════════════════════════════════════════ */}
      {/* 7. ESPORTE — co-admin pode editar                                     */}
      {/* ══════════════════════════════════════════════════════════════════════ */}
      <FormBlock
        id="event-block-esporte"
        title="Esporte"
        icon={Activity}
        isOpen={openSections.esporte}
        onToggle={() => toggleSection('esporte')}
      >
        {/* Categoria e Esporte (simples, no início do bloco) */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[10px] font-black text-slate-400 ml-1">Categoria</label>
            <select
              value={currentSportGroup}
              disabled={isReadOnlyRegistration}
              onChange={(e) => handleSportGroupChange(e.target.value)}
              className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-3 font-black text-xs outline-none cursor-pointer text-slate-700"
            >
              {SPORT_GROUPS.map((g) => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-black text-slate-400 ml-1">Esporte</label>
            <select
              value={currentSportId}
              disabled={isReadOnlyRegistration}
              onChange={(e) => handleSportIdChange(e.target.value)}
              className="w-full h-12 bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed border border-slate-200 rounded-xl px-3 font-black text-xs outline-none cursor-pointer text-slate-700"
            >
              {availableSportsForGroup.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Editor de Regras da Partida (Padrão e por Fase) */}
        <EventMatchRulesEditor
          sportRules={editingEvent.sportRules}
          sportId={currentSportId}
          isReadOnly={isReadOnlyRegistration}
          onChangeSportRules={handleSportRulesChange}
          onChangeTimings={handleSportTimingsChange}
        />
      </FormBlock>

      {/* ══════════════════════════════════════════════════════════════════════ */}
      {/* 8. JUÍZES — liberado para admin global e co-administradores            */}
      {/* ══════════════════════════════════════════════════════════════════════ */}
      <FormBlock
        id="event-block-juizes"
        title="Juízes"
        icon={Gavel}
        isOpen={openSections.juizes}
        onToggle={() => toggleSection('juizes')}
      >
        <EventJudgesManager
          judgePins={editingEvent.judgePins || []}
          judgeNamesByPin={judgeNamesByPin}
          canManageEventAdmins={!isReadOnlyRegistration}
          isReadOnlyRegistration={isReadOnlyRegistration}
          onAddJudge={handleAddJudge}
          onRemoveJudge={handleRemoveJudge}
        />
      </FormBlock>

      {/* ══════════════════════════════════════════════════════════════════════ */}
      {/* 9. AUXILIARES DO EVENTO — gestão operacional delegada                  */}
      {/* ══════════════════════════════════════════════════════════════════════ */}
      <FormBlock
        id="event-block-auxiliares"
        title="Auxiliares do evento"
        icon={ShieldCheck}
        isOpen={openSections.auxiliares}
        onToggle={() => toggleSection('auxiliares')}
      >
        <EventHelpersManager
          helperPins={helperPins}
          coAdminPins={editingEvent.coAdminPins || []}
          canManage={canManageEventHelpers && editingEvent.active === true}
          onAdd={(pin) => handleChangeHelperPins([...new Set([...helperPins, pin])])}
          onRemove={(pin) => handleChangeHelperPins(helperPins.filter((item) => item.toUpperCase().trim() !== pin.toUpperCase().trim()))}
        />
      </FormBlock>

      {/* Configurações próprias do sorteio */}
      <FormBlock
        id="event-block-sorteios"
        title="Sorteios"
        icon={Gift}
        isOpen={openSections.sorteios}
        onToggle={() => toggleSection('sorteios')}
      >
        <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
          <div>
            <p className="text-xs font-black text-amber-800">Elegibilidade, presença e repetição de ganhadores</p>
            <p className="mt-1 text-[10px] font-bold text-slate-500">Brindes e rodadas são gerenciados no card Sorteios do evento.</p>
          </div>
          <label className="space-y-1 text-[10px] font-black text-slate-500">Participantes elegíveis
            <select
              value={editingEvent.raffleSettings?.scope || 'day'}
              disabled={isReadOnlyRegistration || editingEvent.raffle?.status === 'active' || editingEvent.raffle?.status === 'completed'}
              onChange={(e) => handleProtectedChange({ ...editingEvent, raffleSettings: { scope: e.target.value as 'day' | 'event', requirePresence: editingEvent.raffleSettings?.requirePresence ?? true, winnerLimit: editingEvent.raffleSettings?.winnerLimit || 'event' } })}
              className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 disabled:bg-slate-100"
            >
              <option value="day">Check-in do dia do sorteio</option>
              <option value="event">Check-in em qualquer dia do evento</option>
            </select>
          </label>
          <label className="space-y-1 text-[10px] font-black text-slate-500">Limite de brindes por participante
            <select
              value={editingEvent.raffleSettings?.winnerLimit || 'event'}
              disabled={isReadOnlyRegistration || editingEvent.raffle?.status === 'active' || editingEvent.raffle?.status === 'completed'}
              onChange={(e) => handleProtectedChange({ ...editingEvent, raffleSettings: { scope: editingEvent.raffleSettings?.scope || 'day', requirePresence: editingEvent.raffleSettings?.requirePresence ?? true, winnerLimit: e.target.value as 'day' | 'event' } })}
              className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 disabled:bg-slate-100"
            >
              <option value="day">No máximo um brinde por dia</option>
              <option value="event">No máximo um brinde no evento inteiro</option>
            </select>
          </label>
          <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs font-bold text-slate-700">
            <input
              type="checkbox"
              checked={editingEvent.raffleSettings?.requirePresence ?? true}
              disabled={isReadOnlyRegistration || editingEvent.raffle?.status === 'active' || editingEvent.raffle?.status === 'completed'}
              onChange={(e) => handleProtectedChange({ ...editingEvent, raffleSettings: { scope: editingEvent.raffleSettings?.scope || 'day', requirePresence: e.target.checked, winnerLimit: editingEvent.raffleSettings?.winnerLimit || 'event' } })}
            />
            Exigir que o ganhador esteja presente
          </label>
        </div>
      </FormBlock>

      {/* ── Botões de Ação ────────────────────────────────────────────────────── */}
      {isReadOnlyRegistration ? (
        <Button
          onClick={onClose}
          className="w-full !bg-slate-700 hover:!bg-slate-800 !py-4 rounded-xl font-black flex gap-2 text-white shadow-md active:scale-95 transition-all"
        >
          <X size={18} /> Fechar visualização
        </Button>
      ) : (
        <Button
          onClick={onSaveEvent}
          disabled={isSavingEvent}
          className="w-full !bg-amber-500 !py-4 rounded-xl font-black flex gap-2 text-white"
        >
          {isSavingEvent ? <Loader2 className="animate-spin" size={18} /> : <Save size={18} />} Salvar evento
        </Button>
      )}
      {/* ── Modal de Confirmação de Restauração ─────────────────────────────── */}
      {restoreConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 animate-in fade-in">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-amber-600">
              <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-800">Restaurar backup do evento</h3>
                <p className="text-xs font-bold text-slate-400">Confirmação de restauração</p>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 space-y-1.5 text-xs text-slate-700 font-bold">
              <p><span className="text-slate-400 font-medium">Evento:</span> {restoreConfirm.event.name || restoreConfirm.event.pin}</p>
              <p><span className="text-slate-400 font-medium">PIN:</span> {restoreConfirm.event.pin}</p>
              <p><span className="text-slate-400 font-medium">Inscrições:</span> {restoreConfirm.entries.length} atleta(s)</p>
            </div>

            <p className="text-xs text-rose-600 font-bold">
              Atenção: Os dados do formulário serão substituídos pelas informações do backup.
            </p>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRestoreConfirm(null)}
                disabled={isRestoringBackup}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmRestore}
                disabled={isRestoringBackup}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black text-white bg-amber-500 hover:bg-amber-600 shadow-sm cursor-pointer disabled:opacity-50"
              >
                {isRestoringBackup && <Loader2 className="animate-spin" size={14} />}
                <span>{isRestoringBackup ? 'Restaurando...' : 'Confirmar restauração'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
