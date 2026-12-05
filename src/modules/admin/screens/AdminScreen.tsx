import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Upload, Loader2, Sparkles, Plus, Trash2, ChevronDown, Save, Edit2, Database, Wand2, LayoutGrid, Trophy, Type, HelpCircle, Volume2, Info, Crown, Download, RotateCw, Check, Wifi, Eye, EyeOff } from 'lucide-react';
import { getAuthInstance, getDb } from '@infra/firebase';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { deleteAdminEvent, fetchAdminEvents, saveAdminEvent } from '@infra/firebase/adminEvents';
import { saveAdminEventEntry, saveJudgeEventQueue, updateEventEntry } from '@infra/firebase/events';
import {
  fetchAdminIconCatalog,
  type FirebaseAdminCategoryIcon,
  type FirebaseAdminSportIcon,
} from '@infra/firebase/adminIcons';
import { deleteLiveMatchesByIds, fetchLiveMatchesStats as fetchFirebaseLiveMatchesStats } from '@infra/firebase/liveMatches';
import { linkLegacyMatchesToOwnerEmail } from '@infra/firebase/matches';
import { fetchSystemConfig, saveSystemConfigPatch } from '@infra/firebase/systemConfig';
import { countUserProfiles, fetchUsersByDateRange, migrateUsersCreatedAtToTimestamp, searchUserProfiles, updateUserGender, type FirebaseUserWithCreatedAt } from '@infra/firebase/users';
import { AdminConfirmModals, type AdminDeleteConfirm } from '@modules/admin/components/AdminConfirmModals';
import { AdminEventsPanel } from '@modules/admin/components/AdminEventsPanel';
import { AdminHeader } from '@modules/admin/components/AdminHeader';
import { AdminHiddenFileInputs } from '@modules/admin/components/AdminHiddenFileInputs';
import { AdminStatusAlert, type AdminStatus } from '@modules/admin/components/AdminStatusAlert';
import { AdminUsersPanel } from '@modules/admin/components/AdminUsersPanel';
import { AdminVoiceRulesPanel } from '@modules/admin/components/AdminVoiceRulesPanel';
import { deleteAdminIcon, saveAdminIcon, updateAdminUserPlan } from '@modules/admin/services/adminPersistence';
import { clearAdminFirestoreCache } from '@modules/admin/services/adminTechnicalActions';
import type { AdminIconUploadTarget, AdminTab } from '@modules/admin/types';
import { SPORT_LIST as INITIAL_SPORT_LIST, SPORT_GROUPS as INITIAL_SPORT_GROUPS, DEFAULT_VOICE_COMMANDS, APP_VERSION as LOCAL_VERSION } from '../../../constants';
import { Button } from '@shared/components/Button';
import { Toggle } from '@shared/components/Toggle';
import { useUI } from '@modules/ui';
import type { TournamentEvent } from '@modules/events/types';
import { VoiceCommands, ErrorSoundType, Tab } from '../../../types';
import type { UserProfile } from '@modules/auth/types';
import { AdminCommunicationsPanel } from '@modules/communications';
import { playErrorBeep, unlockAudio } from '@modules/game/presentation/hooks/useScoreAnnouncer';
import { isPrimaryAdminEmail, isCoAdminOfEvent, isEventHelper, isJudgeOfEvent } from '@modules/events/services/eventAdminAccess';
import { getSessionLoginMethod, setSessionLoginMethod } from '@modules/auth/services/authSession';

interface Props {
  onBack: () => void;
  onNavigateToTab?: (tab: Tab) => void;
  onOpenRules?: () => void;
  onExportData?: () => void;
  onImportData?: (jsonStr: string) => void;
  onClearAllHistory?: () => void;
  initialTab?: AdminTab;
  onOpenMenu?: () => void;
  userProfile?: UserProfile;
}

type CategoryItem = FirebaseAdminCategoryIcon;
type SportItem = FirebaseAdminSportIcon;

export const AdminScreen: React.FC<Props> = ({ onBack, onNavigateToTab, onOpenRules, onExportData, onImportData, onClearAllHistory, initialTab, onOpenMenu, userProfile }) => {
  const { setModalConfig } = useUI();
  const isPrimary = isPrimaryAdminEmail(userProfile?.email);
  const [adminTab, setAdminTab] = useState<AdminTab>(() => (!isPrimary ? 'events' : initialTab || 'configs'));
  const [loading, setLoading] = useState<string | null>(null);
  const [isFixing, setIsFixing] = useState(false);
  const [showConfirmFix, setShowConfirmFix] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<AdminDeleteConfirm | null>(null);
  const [status, setStatus] = useState<AdminStatus | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('mp_connected') === '1') {
      setStatus({
        type: 'success',
        msg: 'Conta Mercado Pago conectada com sucesso! O split automático já está ativo.',
      });
      window.history.replaceState({}, '', window.location.pathname);
    } else if (params.get('mp_error')) {
      setStatus({
        type: 'error',
        msg: `Erro na autorização do Mercado Pago: ${params.get('mp_error')}`,
      });
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  const [goldenRule, setGoldenRule] = useState(true);
  
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [sports, setSports] = useState<SportItem[]>([]);
  const [selectedCatId, setSelectedCatId] = useState<string>("");
  const [selectedSportId, setSelectedSportId] = useState<string>("");
  const [isEditingId, setIsEditingId] = useState(false);
  
  const [isOpenCat, setIsOpenCat] = useState(false);
  const [isOpenSport, setIsOpenSport] = useState(false);

  const [isCatSaved, setIsCatSaved] = useState(true);
  const [isSportSaved, setIsSportSaved] = useState(true);
  
  const [voiceCommands, setVoiceCommands] = useState<VoiceCommands>(DEFAULT_VOICE_COMMANDS);
  const [errorSound, setErrorSound] = useState<ErrorSoundType>('baixo');
  const [remoteAppVersion, setRemoteAppVersion] = useState(LOCAL_VERSION);
  const [isSavingVoice, setIsSavingVoice] = useState(false);
  const [isVoiceSaved, setIsVoiceSaved] = useState(true);
  const [showFirebaseReauth, setShowFirebaseReauth] = useState(false);
  const [firebaseReauthPassword, setFirebaseReauthPassword] = useState('');
  const [showFirebaseReauthPassword, setShowFirebaseReauthPassword] = useState(false);
  
  const [appUrl, setAppUrl] = useState(() => {
    if (typeof window !== 'undefined' && window.location.origin) {
      if (window.location.hostname.includes('run.app') || window.location.hostname.includes('localhost')) {
        return window.location.origin;
      }
    }
    return "https://myplacar.app.br/";
  });

  const [userSearch, setUserSearch] = useState('');
  const [foundUsers, setFoundUsers] = useState<UserProfile[]>([]);
  const [isSearchingUsers, setIsSearchingUsers] = useState(false);
  const [hasSearchedUsers, setHasSearchedUsers] = useState(false);
  const [userCount, setUserCount] = useState<number | null>(null);
  const [isLoadingUserCount, setIsLoadingUserCount] = useState(false);

  const formatDateInputValue = (date: Date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const [selectedMonthDate, setSelectedMonthDate] = useState(() => new Date());
  const [periodFrom, setPeriodFrom] = useState(() => {
    const d = new Date();
    return formatDateInputValue(new Date(d.getFullYear(), d.getMonth(), 1));
  });
  const [periodTo, setPeriodTo] = useState(() => {
    const d = new Date();
    return formatDateInputValue(new Date(d.getFullYear(), d.getMonth() + 1, 0));
  });
  const [periodUsers, setPeriodUsers] = useState<FirebaseUserWithCreatedAt[]>([]);
  const [isLoadingPeriod, setIsLoadingPeriod] = useState(false);
  const [hasQueriedPeriod, setHasQueriedPeriod] = useState(false);

  const periodLabel = useMemo(() => {
    const monthName = selectedMonthDate.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    return monthName.charAt(0).toUpperCase() + monthName.slice(1);
  }, [selectedMonthDate]);

  const handleSetCurrentMonth = () => {
    const now = new Date();
    setSelectedMonthDate(now);
    setPeriodFrom(formatDateInputValue(new Date(now.getFullYear(), now.getMonth(), 1)));
    setPeriodTo(formatDateInputValue(new Date(now.getFullYear(), now.getMonth() + 1, 0)));
  };

  const handlePrevMonth = () => {
    const newDate = new Date(selectedMonthDate.getFullYear(), selectedMonthDate.getMonth() - 1, 1);
    setSelectedMonthDate(newDate);
    setPeriodFrom(formatDateInputValue(new Date(newDate.getFullYear(), newDate.getMonth(), 1)));
    setPeriodTo(formatDateInputValue(new Date(newDate.getFullYear(), newDate.getMonth() + 1, 0)));
  };

  const handleNextMonth = () => {
    const newDate = new Date(selectedMonthDate.getFullYear(), selectedMonthDate.getMonth() + 1, 1);
    setSelectedMonthDate(newDate);
    setPeriodFrom(formatDateInputValue(new Date(newDate.getFullYear(), newDate.getMonth(), 1)));
    setPeriodTo(formatDateInputValue(new Date(newDate.getFullYear(), newDate.getMonth() + 1, 0)));
  };

  const handleFetchPeriodUsers = async () => {
    if (!periodFrom || !periodTo) return;
    const db = getDb();
    if (!db) return;
    setIsLoadingPeriod(true);
    setHasQueriedPeriod(true);
    try {
      const [fromY, fromM, fromD] = periodFrom.split('-').map(Number);
      const [toY, toM, toD] = periodTo.split('-').map(Number);
      const start = new Date(fromY, fromM - 1, fromD, 0, 0, 0, 0);
      const end = new Date(toY, toM - 1, toD, 23, 59, 59, 999);
      const users = await fetchUsersByDateRange(db, start, end);
      setPeriodUsers(users);
    } catch (error) {
      console.error('Falha ao consultar usuários por período:', error);
      setStatus({ type: 'error', msg: 'Erro ao buscar usuários do período selecionado.' });
      setTimeout(() => setStatus(null), 3000);
    } finally {
      setIsLoadingPeriod(false);
    }
  };

  const [isMigratingDates, setIsMigratingDates] = useState(false);
  const [migrationFeedback, setMigrationFeedback] = useState<string | null>(null);

  const handleMigrateUsersCreatedAt = async () => {
    console.log('[handleMigrateUsersCreatedAt] Iniciando procedimento de migração...');
    const db = getDb();
    if (!db) {
      console.error('[handleMigrateUsersCreatedAt] Firestore db é nulo/indisponível');
      setMigrationFeedback('Erro: Conexão com o banco Firestore não está disponível.');
      return;
    }
    setIsMigratingDates(true);
    setMigrationFeedback('Processando migração para Timestamp...');
    try {
      const res = await migrateUsersCreatedAtToTimestamp(db);
      console.log('[handleMigrateUsersCreatedAt] Resultado obtido:', res);
      const feedbackMsg = `Concluído: ${res.migrated} atualizado(s), ${res.alreadyTimestamp} já eram Timestamp.`;
      setMigrationFeedback(feedbackMsg);
      setStatus({
        type: 'success',
        msg: `Migração concluída! ${res.migrated} usuário(s) atualizado(s) para Timestamp (${res.alreadyTimestamp} já eram Timestamp).`,
      });
      handleFetchPeriodUsers();
    } catch (e: unknown) {
      console.error('[handleMigrateUsersCreatedAt] Erro na migração de datas:', e);
      const errMsg = `Erro ao migrar: ${e instanceof Error ? e.message : String(e)}`;
      setMigrationFeedback(errMsg);
      setStatus({
        type: 'error',
        msg: errMsg,
      });
    } finally {
      setIsMigratingDates(false);
      setTimeout(() => setStatus(null), 6000);
    }
  };

  useEffect(() => {
    if (adminTab !== 'users') return;
    handleFetchPeriodUsers();
  }, [adminTab, periodFrom, periodTo]);

  useEffect(() => {
    if (adminTab !== 'users') return;
    const db = getDb();
    if (!db) return;

    let isCurrent = true;
    setIsLoadingUserCount(true);
    countUserProfiles(db)
      .then(count => {
        if (isCurrent) setUserCount(count);
      })
      .catch(error => console.error('Falha ao contar usuários cadastrados:', error))
      .finally(() => {
        if (isCurrent) setIsLoadingUserCount(false);
      });

    return () => { isCurrent = false; };
  }, [adminTab]);

  const [isOpenCVP, setIsOpenCVP] = useState(false);
  const [isOpenCVS, setIsOpenCVS] = useState(false);
  const [isOpenCVO, setIsOpenCVO] = useState(false);
  const [liveStats, setLiveStats] = useState({ total: 0, expired: 0, expiredIds: [] as string[], inactiveLives: 0, inactiveLivesIds: [] as string[] });
  const [inactiveHours, setInactiveHours] = useState(2);
  const [_isCleaningLives, setIsCleaningLives] = useState(false);
  
  const [eventList, setEventList] = useState<TournamentEvent[]>([]);
  const [isLoadingEvents, setIsLoadingEvents] = useState(false);
  const [editingEvent, setEditingEvent] = useState<TournamentEvent | null>(null);
  const [selectedDashboardEvent, setSelectedDashboardEvent] = useState<TournamentEvent | null>(null);
  const [isSavingEvent, setIsSavingEvent] = useState(false);
  const [showConfirmClearCache, setShowConfirmClearCache] = useState(false);

  const initialEditingEventSnapshotRef = useRef<string | null>(null);
  const [showUnsavedChangesModal, setShowUnsavedChangesModal] = useState(false);
  const [pendingNavigationAction, setPendingNavigationAction] = useState<(() => void) | null>(null);

  const hasUnsavedEventChanges = () => {
    if (!editingEvent || initialEditingEventSnapshotRef.current === null) return false;
    return JSON.stringify(editingEvent) !== initialEditingEventSnapshotRef.current;
  };

  const handleGuardedAction = (action: () => void) => {
    if (hasUnsavedEventChanges()) {
      setPendingNavigationAction(() => action);
      setShowUnsavedChangesModal(true);
    } else {
      action();
    }
  };

  const handleStartEditEvent = (event: TournamentEvent) => {
    handleGuardedAction(() => {
      setEditingEvent(event);
      initialEditingEventSnapshotRef.current = JSON.stringify(event);
    });
  };

  const handleCreateNewEvent = () => {
    const newEvent: TournamentEvent = {
      pin: '',
      name: '',
      active: true,
      eventStatus: 'Em configuração',
      eventType: 'Chave classificatória',
      scoreTarget: 'Inscrito',
      registrationType: 'App',
      setsCount: 1,
      gamesPerSet: 6,
      teamDrawType: 'Manual',
      bracketDrawType: 'Manual',
      matchDrawType: 'Manual',
      paymentType: 'manual',
      organizerEmail: userProfile?.email || '',
      marketplaceFeePercent: 10,
      courtsCount: 1,
      courtNames: ['Quadra 1'],
      queueMatchesPerCourt: 4,
      groupsPerBracket: 2,
      showRegisteredParticipants: false,
      teamFormationMode: 'none',
      allowUserTeamFormation: false,
      allowUserScoreEntry: false,
      rankingMatchesPerTeam: undefined,
      createdAt: Date.now(),
    };
    handleGuardedAction(() => {
      setEditingEvent(newEvent);
      initialEditingEventSnapshotRef.current = JSON.stringify(newEvent);
    });
  };

  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileInputRefImport = useRef<HTMLInputElement>(null);
  const bannerInputRef = useRef<HTMLInputElement>(null);
  const [uploadTarget, setUploadTarget] = useState<AdminIconUploadTarget | null>(null);

  useEffect(() => {
    if (isPrimary) {
      fetchData();
      fetchGlobalConfigs();
    }
  }, [isPrimary]);

  useEffect(() => {
    if (!isPrimary && adminTab !== 'events') {
      setAdminTab('events');
    }
  }, [isPrimary, adminTab]);

  // Se veio de finalização de partida de evento no placar ou de Meus torneios, abre diretamente o evento
  useEffect(() => {
    try {
      const targetPin = sessionStorage.getItem('admin_target_event_pin');
      if (targetPin) {
        setAdminTab('events');
        const db = getDb();
        if (db) {
          import('@infra/firebase/events').then(({ fetchEventByPin, fetchEventEntries }) => {
            Promise.all([fetchEventByPin(db, targetPin), fetchEventEntries(db, targetPin)]).then(([ev, entries]) => {
              if (ev) {
                const accessEvent = ev as TournamentEvent;
                const hasEventAccess = isPrimary || isCoAdminOfEvent(accessEvent, userProfile?.pin) || isEventHelper(accessEvent, userProfile?.pin) || isJudgeOfEvent(accessEvent, userProfile?.pin);
                if (!hasEventAccess) {
                  sessionStorage.removeItem('admin_target_event_pin');
                  onBack();
                  return;
                }
                setSelectedDashboardEvent({ ...accessEvent, entries: (entries || []) as any });
                sessionStorage.removeItem('admin_target_event_pin');
              } else if (!isPrimary) {
                onBack();
              }
            }).catch(() => {
              if (!isPrimary) onBack();
            });
          });
        }
      } else if (!isPrimary && !selectedDashboardEvent) {
        onBack();
      }
    } catch {}
  }, [isPrimary]);

  useEffect(() => {
    if (adminTab === 'events' && isPrimary) {
      fetchEvents();
    }
  }, [adminTab, isPrimary]);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedEventChanges()) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [editingEvent]);

  const slugify = (text: string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '');

  const sortItems = (items: (CategoryItem | SportItem)[]) => {
    return [...items].sort((a, b) => {
      const activeA = a.isActive !== false ? 1 : 0;
      const activeB = b.isActive !== false ? 1 : 0;
      if (activeA !== activeB) return activeB - activeA;
      return a.name.localeCompare(b.name);
    });
  };

  const fetchLiveMatchesStats = async (hours = inactiveHours) => {
    const db = getDb();
    if (!db) return;
    try {
      const stats = await fetchFirebaseLiveMatchesStats(db, undefined, hours);
      setLiveStats(stats);
    } catch (e) { console.error("Erro ao buscar estatísticas de transmissões:", e); }
  };

  const handleHoursChange = (hours: number) => {
    setInactiveHours(hours);
    fetchLiveMatchesStats(hours);
  };

  const fetchEvents = async () => {
    const db = getDb();
    if (!db) return;
    setIsLoadingEvents(true);
    try {
      const list = await fetchAdminEvents(db);
      setEventList(list.sort((a,b) => b.createdAt - a.createdAt));
    } catch (_e) { console.error('Erro ao carregar eventos:', _e); } finally { setIsLoadingEvents(false); }
  };

  const fetchData = async () => {
    const db = getDb();
    if (!db) return;
    try {
      const { categories: catList, sports: sportList } = await fetchAdminIconCatalog(db);
      
      const finalCats = catList.length === 0 ? INITIAL_SPORT_GROUPS.map(g => ({ id: g.id, name: g.name, url: g.icon, isActive: true })) : catList;
      const finalSports = sportList.length === 0 ? INITIAL_SPORT_LIST.map(s => ({ id: s.id, name: s.name, url: s.defaultIcon, group: s.group, engine: s.engine, isActive: true })) : sportList;
      
      setCategories(finalCats);
      setSports(finalSports);
      fetchLiveMatchesStats();
    } catch (e) { console.error(e); }
  };

  const fetchGlobalConfigs = async () => {
    const db = getDb();
    if (!db) return;
    try {
      const data = await fetchSystemConfig(db);
      if (data) {
        setGoldenRule(data.goldenRuleEnabled ?? true);
        if (data.voiceCommands) setVoiceCommands(data.voiceCommands);
        if (data.errorSoundType) setErrorSound(data.errorSoundType);
        if (data.appVersion) setRemoteAppVersion(data.appVersion);
        if (data.appUrl) {
          const isDev = window.location.hostname.includes('run.app') || window.location.hostname.includes('localhost');
          if (!isDev) {
            setAppUrl(data.appUrl);
          }
        }
      }
    } catch (e) { console.error(e); }
  };

  const handleDeleteExpiredLives = async () => {
    const db = getDb();
    if (!db || liveStats.expiredIds.length === 0) return;
    setIsCleaningLives(true);
    try {
      await deleteLiveMatchesByIds(db, liveStats.expiredIds);
      setStatus({ type: 'success', msg: `${liveStats.expired} transmissões removidas com sucesso.` });
      fetchLiveMatchesStats();
    } catch (_e) {
      setStatus({ type: 'error', msg: "Erro ao remover transmissões." });
    } finally {
      setIsCleaningLives(false);
      setDeleteConfirm(null);
      setTimeout(() => setStatus(null), 3000);
    }
  };

  const handleDeleteInactiveLives = async () => {
    const db = getDb();
    if (!db || liveStats.inactiveLivesIds.length === 0) return;
    setIsCleaningLives(true);
    try {
      await deleteLiveMatchesByIds(db, liveStats.inactiveLivesIds);
      setStatus({ type: 'success', msg: `${liveStats.inactiveLives} transmissões removidas com sucesso.` });
      fetchLiveMatchesStats();
    } catch (_e) {
      setStatus({ type: 'error', msg: "Erro ao remover transmissões." });
    } finally {
      setIsCleaningLives(false);
      setDeleteConfirm(null);
      setTimeout(() => setStatus(null), 3000);
    }
  };

  const confirmDelete = async () => {
    if (!deleteConfirm) return;
    const { type, id } = deleteConfirm;
    
    if (type === 'expired_lives') {
      handleDeleteExpiredLives();
      return;
    }

    if (type === 'inactive_lives_config') {
      handleDeleteInactiveLives();
      return;
    }

    if (type === 'event') {
      const db = getDb();
      if (!db) return;
      try {
        await deleteAdminEvent(db, id);
        setEventList(prev => prev.filter(e => e.pin !== id));
        setStatus({ type: 'success', msg: "Evento removido com sucesso." });
      } catch (_e) {
        setStatus({ type: 'error', msg: "Erro ao remover evento." });
      } finally {
        setTimeout(() => setStatus(null), 2000);
      }
      return;
    }

    if (type === 'category' || type === 'sport') {
      const db = getDb();
      if (!db) return;
      try {
        await deleteAdminIcon(db, type, id);
        if (type === 'category') { setCategories(prev => prev.filter(c => c.id !== id)); setSelectedCatId(""); }
        else { setSports(prev => prev.filter(s => s.id !== id)); setSelectedSportId(""); }
        setStatus({ type: 'success', msg: "Excluído com sucesso." });
      } catch (_e) { setStatus({ type: 'error', msg: "Erro ao excluir." }); } finally {
        setDeleteConfirm(null);
        setTimeout(() => setStatus(null), 2000);
      }
    }
  };

  const handleSearchUsers = async (searchOverride?: string) => {
    const term = (typeof searchOverride === 'string' ? searchOverride : userSearch).trim();
    if (!term) {
      setFoundUsers([]);
      setHasSearchedUsers(false);
      setIsSearchingUsers(false);
      return;
    }
    setIsSearchingUsers(true);
    setHasSearchedUsers(true);
    const db = getDb();
    if (!db) {
      setIsSearchingUsers(false);
      return;
    }
    try {
      const list = await searchUserProfiles(db, term);
      setFoundUsers(list);
    } catch (e) {
      console.error('Falha ao buscar usuários:', e);
    } finally {
      setIsSearchingUsers(false);
    }
  };

  const handleClearUserSearch = () => {
    setUserSearch('');
    setFoundUsers([]);
    setHasSearchedUsers(false);
    setIsSearchingUsers(false);
  };

  useEffect(() => {
    if (adminTab !== 'users') return;
    const term = userSearch.trim();
    if (!term) {
      setFoundUsers([]);
      setHasSearchedUsers(false);
      setIsSearchingUsers(false);
      return;
    }
    const timer = setTimeout(() => {
      handleSearchUsers(term);
    }, 300);
    return () => clearTimeout(timer);
  }, [userSearch, adminTab]);

  const toggleUserPremium = async (user: UserProfile) => {
    const db = getDb();
    if (!db) return;
    const nextPlan: 'free' | 'premium' = user.planType === 'premium' ? 'free' : 'premium';
    try {
      await updateAdminUserPlan(db, user, nextPlan);
      setFoundUsers(prev => prev.map(u => u.email === user.email ? { ...u, planType: nextPlan } : u));
      setStatus({ type: 'success', msg: `Usuário ${user.nickname} agora é ${nextPlan === 'premium' ? 'premium' : 'free'}` });
      setTimeout(() => setStatus(null), 2000);
    } catch (_e) { setStatus({ type: 'error', msg: "Falha ao atualizar plano." }); }
  };

  const toggleUserGender = async (user: UserProfile) => {
    const db = getDb();
    if (!db) return;
    const currentGender: 'M' | 'F' = user.gender === 'F' ? 'F' : 'M';
    const nextGender: 'M' | 'F' = currentGender === 'M' ? 'F' : 'M';
    const userTargetEmail = (user.email || '').toLowerCase().trim();

    if (!userTargetEmail) {
      setStatus({ type: 'error', msg: 'Usuário sem e-mail válido para salvar.' });
      setTimeout(() => setStatus(null), 2500);
      return;
    }

    // Atualização otimista imediata na interface
    setFoundUsers(prev =>
      prev.map(u => (u.email?.toLowerCase().trim() === userTargetEmail ? { ...u, gender: nextGender } : u))
    );
    setPeriodUsers(prev =>
      prev.map(u =>
        (u.email?.toLowerCase().trim() === userTargetEmail || u.id?.toLowerCase().trim() === userTargetEmail)
          ? { ...u, gender: nextGender }
          : u
      )
    );

    try {
      await updateUserGender(db, userTargetEmail, nextGender);
      setStatus({
        type: 'success',
        msg: `Gênero de ${user.nickname || user.name || userTargetEmail} alterado para ${nextGender === 'F' ? 'Feminino' : 'Masculino'}.`,
      });
      setTimeout(() => setStatus(null), 2000);
    } catch (error) {
      console.error('Falha ao atualizar gênero do usuário:', error);
      // Reverte caso falhe
      setFoundUsers(prev =>
        prev.map(u => (u.email?.toLowerCase().trim() === userTargetEmail ? { ...u, gender: currentGender } : u))
      );
      setPeriodUsers(prev =>
        prev.map(u =>
          (u.email?.toLowerCase().trim() === userTargetEmail || u.id?.toLowerCase().trim() === userTargetEmail)
            ? { ...u, gender: currentGender }
            : u
        )
      );
      setStatus({ type: 'error', msg: 'Falha ao salvar gênero no banco.' });
      setTimeout(() => setStatus(null), 2000);
    }
  };

  const executeFixLegacyMatches = async () => {
    setShowConfirmFix(false);
    setIsFixing(true);
    const db = getDb();
    if (!db) return;

    try {
      const linkedCount = await linkLegacyMatchesToOwnerEmail(db, userProfile?.email || '');
      if (linkedCount > 0) {
        setStatus({ type: 'success', msg: `${linkedCount} partidas vinculadas com sucesso!` });
      } else {
        setStatus({ type: 'success', msg: "Nenhuma partida órfã encontrada." });
      }
    } catch (e: unknown) {
      console.error(e);
      setStatus({ type: 'error', msg: "Falha na atualização em massa." });
    } finally {
      setIsFixing(false);
      setTimeout(() => setStatus(null), 3000);
    }
  };

  const toggleGoldenRule = async (val: boolean) => {
    setGoldenRule(val);
    const db = getDb();
    if (!db) return;
    try {
      await saveSystemConfigPatch(db, { goldenRuleEnabled: val });
      setStatus({ type: 'success', msg: "Regra de ouro atualizada!" });
      setTimeout(() => setStatus(null), 2000);
    } catch (_e) { setStatus({ type: 'error', msg: "Falha ao salvar." }); }
  };

  const persistVoiceConfigs = async () => {
    const db = getDb();
    if (!db) throw new Error('Sem conexão com o Firebase. Verifique a internet e tente novamente.');
    await saveSystemConfigPatch(db, {
      voiceCommands: voiceCommands,
      errorSoundType: errorSound,
      appVersion: remoteAppVersion,
      appUrl: appUrl
    });
    setStatus({ type: 'success', msg: "Configurações globais salvas!" });
    setIsVoiceSaved(true);
    setShowFirebaseReauth(false);
    setFirebaseReauthPassword('');
    setShowFirebaseReauthPassword(false);
  };

  const handleSaveVoiceConfigs = async () => {
    const auth = getAuthInstance();
    const authenticatedEmail = auth?.currentUser?.email?.trim().toLowerCase();
    const adminEmail = userProfile?.email?.trim().toLowerCase();
    const isBiometricSession = getSessionLoginMethod() === 'biometric';
    if (isBiometricSession || !authenticatedEmail || (adminEmail && authenticatedEmail !== adminEmail)) {
      setShowFirebaseReauth(true);
      return;
    }
    setIsSavingVoice(true);
    try {
      await persistVoiceConfigs();
    } catch (error) {
      console.error('[AdminScreen] Falha ao salvar configurações globais:', error);
      const message = error instanceof Error ? error.message : String(error);
      const isPermissionError = message.toLowerCase().includes('permission-denied') || message.toLowerCase().includes('insufficient permissions');
      setStatus({
        type: 'error',
        msg: isPermissionError
          ? 'O Firebase recusou a gravação. Confirme sua conta administradora e tente novamente.'
          : message || 'Erro ao salvar configurações.',
      });
    } finally {
      setIsSavingVoice(false);
      setTimeout(() => setStatus(null), 4000);
    }
  };

  const handleFirebaseReauth = async () => {
    const email = userProfile?.email?.trim().toLowerCase();
    const auth = getAuthInstance();
    if (!email || !auth || !firebaseReauthPassword) {
      setStatus({ type: 'error', msg: 'Informe a senha da conta administradora para confirmar o acesso.' });
      return;
    }
    setIsSavingVoice(true);
    try {
      await signInWithEmailAndPassword(auth, email, firebaseReauthPassword);
      setSessionLoginMethod('password');
      await persistVoiceConfigs();
    } catch (error) {
      console.error('[AdminScreen] Falha na confirmação da conta Firebase:', error);
      const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
      const message = code.includes('invalid-credential') || code.includes('wrong-password')
        ? 'Senha incorreta. Confira a senha da conta administradora e tente novamente.'
        : error instanceof Error ? error.message : 'Não foi possível confirmar a conta no Firebase.';
      setStatus({ type: 'error', msg: message });
    } finally {
      setIsSavingVoice(false);
      setTimeout(() => setStatus(null), 4000);
    }
  };

  const updateCommandField = (field: keyof VoiceCommands, value: string) => {
    const list = value.split(',').map(s => s.trim().toLowerCase()).filter(s => s.length > 0);
    setVoiceCommands(prev => ({ ...prev, [field]: list }));
    setIsVoiceSaved(false);
  };

  const handleSaveItem = async (type: 'category' | 'sport', item: CategoryItem | SportItem) => {
    const db = getDb();
    if (!db) return;
    setLoading(item.id);
    try {
      const itemWithTimestamp = { ...item, updatedAt: new Date().toISOString() };
      await saveAdminIcon(db, type, itemWithTimestamp);
      setStatus({ type: 'success', msg: "Salvo com sucesso!" });
      setIsEditingId(false);
      if (type === 'category') setIsCatSaved(true);
      else setIsSportSaved(true);
    } catch (_e) { setStatus({ type: 'error', msg: "Erro ao salvar." }); } finally {
      setLoading(null);
      setTimeout(() => setStatus(null), 2000);
    }
  };

  const handleAddNew = (type: 'category' | 'sport') => {
    const tempId = `novo-${Date.now()}`;
    if (type === 'category') {
      const newItem = { id: tempId, name: "Nova categoria", url: "📁", isActive: true };
      setCategories(prev => [...prev, newItem]);
      setSelectedCatId(tempId);
      setIsEditingId(true);
      setIsCatSaved(false);
    } else {
      const newItem = { id: tempId, name: "Novo esporte", url: "⚽", group: selectedCatId || "outros", engine: "rally", isActive: true };
      setSports(prev => [...prev, newItem]);
      setSelectedSportId(tempId);
      setIsEditingId(true);
      setIsSportSaved(false);
    }
  };

  const handleIdChange = (type: 'category' | 'sport', oldId: string, newId: string) => {
    const cleanId = slugify(newId);
    if (type === 'category') {
      setCategories(prev => prev.map(c => c.id === oldId ? { ...c, id: cleanId } : c));
      setSelectedCatId(cleanId);
      setIsCatSaved(false);
    } else {
      setSports(prev => prev.map(s => s.id === oldId ? { ...s, id: cleanId } : s));
      setSelectedSportId(cleanId);
      setIsSportSaved(false);
    }
  };

  const handleSaveEvent = async (): Promise<boolean> => {
    if (!editingEvent?.pin || !editingEvent?.name) return false;
    setIsSavingEvent(true);
    const db = getDb();
    if (!db) {
      setIsSavingEvent(false);
      setStatus({ type: 'error', msg: 'Erro: banco de dados indisponível.' });
      setTimeout(() => setStatus(null), 2000);
        return false;
    }
    try {
      await saveAdminEvent(db, editingEvent, userProfile?.email, userProfile?.pin);
      setEventList((prev) => {
        const exists = prev.some((ev) => ev.pin === editingEvent.pin);
        if (exists) {
          return prev.map((ev) => (ev.pin === editingEvent.pin ? editingEvent : ev));
        }
        return [editingEvent, ...prev];
      });
      setStatus({ type: 'success', msg: 'Evento salvo com sucesso!' });
      setEditingEvent(null);
      initialEditingEventSnapshotRef.current = null;
        return true;
    } catch (e) {
      console.error('Erro ao salvar evento:', e);
      const errMsg = e instanceof Error ? e.message : String(e);
      setStatus({ type: 'error', msg: `Erro ao salvar evento: ${errMsg}` });
      setModalConfig({
        title: 'Erro ao salvar evento',
        message: errMsg.includes('longer than 1048487 bytes')
          ? 'A imagem selecionada para a capa do evento é muito grande para o banco de dados (limite de 1MB). Por favor, selecione a imagem novamente para que ela seja comprimida automaticamente.'
          : `Não foi possível salvar o evento: ${errMsg}`,
        confirmLabel: 'Entendido',
        onConfirm: () => setModalConfig(null),
      });
        return false;
    } finally {
      setIsSavingEvent(false);
      setTimeout(() => setStatus(null), 4000);
    }
  };

  const handleSaveDashboardEvent = async (updatedEvent: TournamentEvent) => {
    if (!updatedEvent.pin) return;
    const db = getDb();
    if (!db) return;
    try {
      const isQueueOnlyJudge = !isPrimary
        && selectedDashboardEvent?.pin === updatedEvent.pin
        && isJudgeOfEvent(selectedDashboardEvent, userProfile?.pin)
        && !isCoAdminOfEvent(selectedDashboardEvent, userProfile?.pin)
        && !isEventHelper(selectedDashboardEvent, userProfile?.pin);
      if (isQueueOnlyJudge) {
        await saveJudgeEventQueue(updatedEvent.pin, userProfile?.email || '', userProfile?.pin || '', {
          matches: updatedEvent.matches,
          pairs: updatedEvent.pairs,
        });
        const { entries: _entries, ...eventWithoutEntries } = updatedEvent;
        setEventList((prev) => prev.map((ev) => (ev.pin === updatedEvent.pin ? { ...eventWithoutEntries } : ev)));
        return;
      }

      const previousEntries = selectedDashboardEvent?.pin === updatedEvent.pin
        ? selectedDashboardEvent.entries || []
        : [];
      const previousByPin = new Map(previousEntries.map((entry) => [entry.pin, entry]));
      const changedPaymentEntries = (updatedEvent.entries || []).filter((entry) => {
        const previous = previousByPin.get(entry.pin);
        return previous && (
          previous.paymentStatus !== entry.paymentStatus ||
          JSON.stringify(previous.payments || []) !== JSON.stringify(entry.payments || []) ||
          previous.paidAmount !== entry.paidAmount
        );
      });

      await Promise.all(changedPaymentEntries.map(async (entry) => {
        if (!entry.email) throw new Error(`A inscrição ${entry.registrationId || entry.pin} não tem e-mail para localizar o cadastro no Firebase.`);
        try {
          await updateEventEntry(db, updatedEvent.pin, entry.email, {
            paymentStatus: entry.paymentStatus,
            payments: entry.payments,
            paidAmount: entry.paidAmount,
          });
        } catch (err: unknown) {
          const firebaseErr = err as { code?: string; message?: string };
          const isPermissionError = firebaseErr?.code === 'permission-denied' || firebaseErr?.message?.includes('Missing or insufficient permissions');
          if (!isPermissionError || !userProfile?.email) throw err;
          await saveAdminEventEntry(db, updatedEvent.pin, entry as any, userProfile.email);
        }
      }));

      await saveAdminEvent(db, updatedEvent, userProfile?.email, userProfile?.pin);
      // Update eventList without entries to keep the list clean
      const { entries: _entries, ...eventWithoutEntries } = updatedEvent;
      setEventList((prev) => prev.map((ev) => (ev.pin === updatedEvent.pin ? { ...eventWithoutEntries } : ev)));
    } catch (e) {
      console.error('Erro ao atualizar dados do evento:', e);
      const errMsg = e instanceof Error ? e.message : String(e);
      setStatus({ type: 'error', msg: `Erro ao salvar: ${errMsg}` });
      setModalConfig({
        title: 'Erro ao salvar evento',
        message: errMsg.includes('longer than 1048487 bytes')
          ? 'A imagem selecionada para a capa do evento é muito grande para o banco de dados (limite de 1MB). Por favor, selecione a imagem novamente para que ela seja comprimida automaticamente.'
          : `Não foi possível salvar o evento: ${errMsg}`,
        confirmLabel: 'Entendido',
        onConfirm: () => setModalConfig(null),
      });
      setTimeout(() => setStatus(null), 4000);
    }
  };

  const handleEventBannerLoaded = (bannerUrl: string) => {
    if (!editingEvent) return;
    setEditingEvent({ ...editingEvent, bannerUrl });
  };

  const handleIconFileLoaded = (target: AdminIconUploadTarget, base64: string) => {
    if (target.type === 'category') {
      setCategories(prev => prev.map(c => c.id === target.id ? { ...c, url: base64 } : c));
      setIsCatSaved(false);
    } else {
      setSports(prev => prev.map(s => s.id === target.id ? { ...s, url: base64 } : s));
      setIsSportSaved(false);
    }
  };

  const currentCat = categories.find(c => c.id === selectedCatId);
  const currentSport = sports.find(s => s.id === selectedSportId);
  const sortedCategories = sortItems(categories);
  const sortedSports = sortItems(sports);

  return (
    <div className="min-h-screen bg-[#f3f4f6] flex flex-col animate-in fade-in">
      <AdminConfirmModals
        showClearCache={showConfirmClearCache}
        showFixLegacyMatches={showConfirmFix}
        deleteConfirm={deleteConfirm}
        showUnsavedChanges={showUnsavedChangesModal}
        onCancelClearCache={() => setShowConfirmClearCache(false)}
        onConfirmClearCache={clearAdminFirestoreCache}
        onCancelFixLegacyMatches={() => setShowConfirmFix(false)}
        onConfirmFixLegacyMatches={executeFixLegacyMatches}
        onCancelDelete={() => setDeleteConfirm(null)}
        onConfirmDelete={confirmDelete}
        onCancelUnsavedChanges={() => {
          setShowUnsavedChangesModal(false);
          setPendingNavigationAction(null);
        }}
        onConfirmUnsavedChanges={() => {
          setShowUnsavedChangesModal(false);
          setEditingEvent(null);
          initialEditingEventSnapshotRef.current = null;
          if (pendingNavigationAction) {
            pendingNavigationAction();
            setPendingNavigationAction(null);
          }
        }}
          isSavingEvent={isSavingEvent}
          onSaveAndExitUnsavedChanges={async () => {
            const saved = await handleSaveEvent();
            if (!saved) return;
            setShowUnsavedChangesModal(false);
            if (pendingNavigationAction) {
              pendingNavigationAction();
              setPendingNavigationAction(null);
            }
          }}
      />

      <AdminHeader
        activeTab={adminTab}
        hideTabs={!isPrimary}
        onOpenMenu={onOpenMenu}
        onBack={() => handleGuardedAction(() => {
          if (editingEvent) {
            setEditingEvent(null);
            initialEditingEventSnapshotRef.current = null;
          } else if (selectedDashboardEvent) {
            setSelectedDashboardEvent(null);
            if (!isPrimary) {
              onBack();
            }
          } else {
            onBack();
          }
        })}
        onSelectTab={(tab) => handleGuardedAction(() => {
          if (!isPrimary) return;
          setEditingEvent(null);
          setSelectedDashboardEvent(null);
          initialEditingEventSnapshotRef.current = null;
          setAdminTab(tab);
        })}
      />

      <main className="flex-1 p-6 space-y-8 max-w-md mx-auto w-full pb-40">
        <AdminStatusAlert status={status} />

        {showFirebaseReauth && (
          <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-3">
            <p className="text-sm font-black text-amber-900">Confirme sua conta para salvar</p>
            <p className="text-xs font-semibold text-amber-800">
              O login biométrico abriu o app, mas para gravar configurações administrativas o Firebase pede a senha de {userProfile?.email}.
            </p>
            <div className="relative">
              <input
                type={showFirebaseReauthPassword ? 'text' : 'password'}
                value={firebaseReauthPassword}
                onChange={event => setFirebaseReauthPassword(event.target.value)}
                autoComplete="current-password"
                placeholder="Senha da conta administradora"
                className="w-full h-12 rounded-xl border border-amber-200 bg-white px-4 pr-12 text-base font-semibold text-black outline-none"
              />
              <button
                type="button"
                onClick={() => setShowFirebaseReauthPassword(value => !value)}
                aria-label={showFirebaseReauthPassword ? 'Ocultar senha' : 'Visualizar senha'}
                title={showFirebaseReauthPassword ? 'Ocultar senha' : 'Visualizar senha'}
                className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-slate-500 hover:text-slate-800"
              >
                {showFirebaseReauthPassword ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>
            <div className="flex gap-2">
              <Button onClick={() => { setShowFirebaseReauth(false); setFirebaseReauthPassword(''); setShowFirebaseReauthPassword(false); }} className="flex-1 !bg-slate-200 !text-slate-800 rounded-xl font-bold">Cancelar</Button>
              <Button onClick={handleFirebaseReauth} disabled={isSavingVoice || !firebaseReauthPassword} className="flex-1 !bg-amber-500 rounded-xl font-bold text-white disabled:opacity-50">
                {isSavingVoice ? <Loader2 className="animate-spin" size={18} /> : 'Confirmar e salvar'}
              </Button>
            </div>
          </section>
        )}

        {adminTab === 'configs' && (
          <>
            <section className="bg-white p-6 rounded-[2.5rem] shadow-sm border border-white space-y-5">
              <div className="p-4 bg-slate-50 rounded-2xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black text-black">Versão do sistema</span>
                </div>
                <input type="text" value={remoteAppVersion} onChange={(e) => { setRemoteAppVersion(e.target.value); setIsVoiceSaved(false); }} className="w-full h-[52px] bg-white border rounded-xl px-4 font-black text-lg text-black outline-none" />
              </div>
              <div className="p-4 bg-slate-50 rounded-2xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black text-black">Url do sistema</span>
                </div>
                <div className="relative">
                  <select
                    value={appUrl}
                    onChange={(e) => { setAppUrl(e.target.value); setIsVoiceSaved(false); }}
                    className="w-full h-[52px] bg-white border rounded-xl px-4 font-black text-sm text-black outline-none appearance-none"
                  >
                    <option value="https://myplacar.app.br/">Domínio próprio (myplacar.app.br)</option>
                    <option value="https://my-placar.vercel.app/">Vercel (vercel.app)</option>
                  </select>
                  <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-gray-400">
                    <ChevronDown size={20} />
                  </div>
                </div>
              </div>
              <div className="px-2">
                <Button onClick={handleSaveVoiceConfigs} disabled={isSavingVoice} className={`w-full !py-4 rounded-2xl font-black text-white shadow-xl flex gap-2 ${isVoiceSaved ? '!bg-[#3b82f6]' : '!bg-amber-500'}`}>{isSavingVoice ? <Loader2 className="animate-spin" size={18} /> : <Save size={18} />} Salvar alterações</Button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button onClick={onExportData} className="w-full !bg-blue-600 !py-3 rounded-xl font-black flex gap-2 text-white text-xs">
                  <Download size={16} /> Exportar
                </Button>
                <Button onClick={() => fileInputRefImport.current?.click()} className="w-full !bg-emerald-600 !py-3 rounded-xl font-black flex gap-2 text-white text-xs">
                  <Upload size={16} /> Importar
                </Button>
              </div>
            </section>

            <div className="space-y-3">
              <div className="flex items-center gap-2 px-2">
                <Database size={20} className="text-indigo-500" />
                <h2 className="text-sm font-black text-black">Manutenção</h2>
              </div>

              <section className="bg-white p-6 rounded-[2.5rem] shadow-sm border border-white space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 bg-amber-400 rounded-2xl flex items-center justify-center text-white shadow-md"><Sparkles size={24} /></div>
                    <div className="text-left"><p className="text-base font-black text-black leading-tight">Regra de ouro</p><p className="text-[11px] font-bold text-black">Sentence case global</p></div>
                  </div>
                  <Toggle id="toggle-golden-rule" checked={goldenRule} onChange={toggleGoldenRule} />
                </div>
                <div className="pt-2 border-t border-gray-100 space-y-2">
                  <button
                    onClick={() => setShowConfirmClearCache(true)}
                    className="w-full py-3 bg-red-50 text-red-600 rounded-xl font-black text-[10px] flex items-center justify-center gap-2"
                  >
                    <RotateCw size={14} /> Limpar cache do banco de dados
                  </button>
                  <button
                    onClick={handleMigrateUsersCreatedAt}
                    disabled={isMigratingDates}
                    className="w-full py-3 bg-blue-50 text-blue-600 rounded-xl font-black text-[10px] flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {isMigratingDates ? <Loader2 className="animate-spin" size={14} /> : <Database size={14} />}
                    Padronizar datas de usuários para Timestamp
                  </button>
                </div>
              </section>

              <section className="bg-white p-6 rounded-[2.5rem] shadow-sm border border-white space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-rose-500 rounded-2xl flex items-center justify-center text-white shadow-md"><Wifi size={24} /></div>
                  <div>
                    <p className="text-base font-black text-black leading-tight">Transmissões ao vivo</p>
                    <p className="text-[11px] font-bold text-gray-500">{liveStats.total} ativas · {liveStats.expired} expiradas · {liveStats.inactiveLives} inativas</p>
                  </div>
                </div>

                <div className="pt-2 border-t border-gray-100 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-black text-gray-600">Inativas há mais de</span>
                    <div className="flex items-center gap-1">
                      {[1, 2, 4, 8, 24].map(h => (
                        <button
                          key={h}
                          onClick={() => handleHoursChange(h)}
                          className={`w-9 h-9 rounded-xl text-xs font-black transition-colors ${
                            inactiveHours === h
                              ? 'bg-rose-500 text-white shadow-md'
                              : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                          }`}
                        >
                          {h}h
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    onClick={() => setDeleteConfirm({ type: 'inactive_lives_config', id: String(inactiveHours), count: liveStats.inactiveLives })}
                    disabled={liveStats.inactiveLives === 0}
                    className="w-full py-3 bg-rose-50 text-rose-600 rounded-xl font-black text-[10px] flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Trash2 size={14} /> Limpar {liveStats.inactiveLives} transmissão{liveStats.inactiveLives !== 1 ? 'ões' : ''} inativa{liveStats.inactiveLives !== 1 ? 's' : ''}
                  </button>

                  {liveStats.expired > 0 && (
                    <button
                      onClick={() => setDeleteConfirm({ type: 'expired_lives', id: 'expired', count: liveStats.expired })}
                      className="w-full py-3 bg-orange-50 text-orange-600 rounded-xl font-black text-[10px] flex items-center justify-center gap-2"
                    >
                      <Trash2 size={14} /> Limpar {liveStats.expired} transmissão{liveStats.expired !== 1 ? 'ões' : ''} expirada{liveStats.expired !== 1 ? 's' : ''} (+24h)
                    </button>
                  )}
                </div>
              </section>

              <AdminVoiceRulesPanel
                voiceCommands={voiceCommands}
                isOpenCVP={isOpenCVP}
                isOpenCVS={isOpenCVS}
                isOpenCVO={isOpenCVO}
                onToggleCVP={() => setIsOpenCVP(!isOpenCVP)}
                onToggleCVS={() => setIsOpenCVS(!isOpenCVS)}
                onToggleCVO={() => setIsOpenCVO(!isOpenCVO)}
                onUpdateCommandField={updateCommandField}
              />

            </div>
          </>
        )}

        {adminTab === 'users' && (
          <AdminUsersPanel
            userSearch={userSearch}
            foundUsers={foundUsers}
            userCount={userCount}
            isLoadingUserCount={isLoadingUserCount}
            isSearchingUsers={isSearchingUsers}
            hasSearchedUsers={hasSearchedUsers}
            onUserSearchChange={setUserSearch}
            onSearchUsers={() => handleSearchUsers()}
            onClearUserSearch={handleClearUserSearch}
            onToggleUserPremium={toggleUserPremium}
            onToggleUserGender={toggleUserGender}
            periodFrom={periodFrom}
            periodTo={periodTo}
            periodUsers={periodUsers}
            isLoadingPeriod={isLoadingPeriod}
            hasQueriedPeriod={hasQueriedPeriod}
            onPeriodFromChange={setPeriodFrom}
            onPeriodToChange={setPeriodTo}
            onFetchPeriod={handleFetchPeriodUsers}
            onSetCurrentMonth={handleSetCurrentMonth}
            onPrevMonth={handlePrevMonth}
            onNextMonth={handleNextMonth}
            periodLabel={periodLabel}
            onMigrateDates={handleMigrateUsersCreatedAt}
            isMigratingDates={isMigratingDates}
            migrationFeedback={migrationFeedback}
          />
        )}

        {adminTab === 'icons' && (
          <div className="space-y-8 animate-in fade-in">
            <section className="space-y-4">
              <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2">
                  <LayoutGrid size={18} className="text-blue-500" />
                  <h2 className="text-[13px] font-black text-black tracking-tight">Categorias</h2>
                </div>
                <button onClick={() => handleAddNew('category')} className="p-1.5 bg-blue-500 text-white rounded-lg shadow-sm active:scale-90">
                  <Plus size={18} />
                </button>
              </div>

              <div className="bg-white rounded-[2.5rem] p-6 shadow-sm border border-white space-y-6 relative">
                <div className="relative">
                  <button onClick={() => setIsOpenCat(!isOpenCat)} className="w-full h-[60px] bg-gray-50 border border-gray-100 rounded-2xl px-5 flex items-center justify-between text-base font-black text-gray-900 outline-none">
                    <span>{currentCat ? currentCat.name : "Selecionar categoria..."}</span>
                    <ChevronDown size={20} className={`transition-transform ${isOpenCat ? 'rotate-180' : ''}`} />
                  </button>
                  {isOpenCat && (
                    <div className="absolute top-[65px] left-0 right-0 bg-white border border-gray-100 rounded-2xl shadow-xl z-[60] py-2 overflow-hidden max-h-[300px] overflow-y-auto no-scrollbar">
                      {sortedCategories.map(c => (
                        <div key={c.id} onClick={() => { setSelectedCatId(c.id); setIsEditingId(false); setIsCatSaved(true); setIsOpenCat(false); }} className={`px-5 py-4 flex items-center justify-between hover:bg-gray-50 active:bg-gray-100 cursor-pointer border-b border-gray-50 last:border-0 ${selectedCatId === c.id ? 'bg-blue-50' : ''}`}>
                          <span className="font-bold text-gray-800">{c.name}</span>
                          <div className="pointer-events-none scale-90">
                            <Toggle id={`list-cat-${c.id}`} checked={c.isActive !== false} onChange={() => {}} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {currentCat && (
                  <div className="space-y-4 pt-4 border-t border-gray-100 animate-in zoom-in">
                    <div className="space-y-2">
                      <label className="text-[10px] font-bold text-gray-400 ml-1">Id do banco (único)</label>
                      <div className="relative">
                        <input type="text" value={currentCat.id} disabled={!isEditingId} onChange={(e) => handleIdChange('category', currentCat.id, e.target.value)} className="w-full h-[45px] bg-gray-100 border border-gray-200 rounded-xl px-4 font-mono text-xs font-bold text-gray-500 outline-none" />
                        {!isEditingId && <button onClick={() => setIsEditingId(true)} className="absolute right-3 top-1/2 -translate-y-1/2 text-blue-500"><Edit2 size={14}/></button>}
                      </div>
                    </div>
                    <div className="flex gap-3">
                      <div className="flex-1"><input type="text" value={currentCat.name} onChange={(e) => { setCategories(prev => prev.map(c => c.id === currentCat.id ? { ...c, name: e.target.value } : c)); setIsCatSaved(false); }} className="w-full h-[52px] bg-white border border-gray-200 rounded-xl px-4 font-black text-sm text-gray-900 focus:outline-none" placeholder="Nome visível" /></div>
                      <button onClick={() => { setUploadTarget({ id: currentCat.id, type: 'category' }); fileInputRef.current?.click(); }} className="w-[52px] h-[52px] bg-white border border-gray-200 rounded-xl flex items-center justify-center text-2xl overflow-hidden shadow-sm shrink-0 active:scale-95">{currentCat.url?.startsWith('http') || currentCat.url?.startsWith('data') ? <img src={currentCat.url} className="w-full h-full object-cover" /> : currentCat.url}</button>
                    </div>
                    <div className="flex gap-2 items-center h-[52px]">
                      <div className="bg-gray-50 px-3 h-full rounded-2xl border border-gray-100 flex items-center gap-2 flex-1 justify-center">
                        <span className="text-[10px] font-bold text-gray-500">Ativo</span>
                        <Toggle id={`toggle-cat-${currentCat.id}`} checked={currentCat.isActive !== false} onChange={(val) => { setCategories(prev => prev.map(c => c.id === currentCat.id ? { ...c, isActive: val } : c)); setIsCatSaved(false); }} />
                      </div>
                      <Button onClick={() => handleSaveItem('category', currentCat)} className={`flex-[2] h-full !rounded-2xl !text-xs shadow-lg transition-colors ${isCatSaved ? '!bg-green-500' : '!bg-yellow-500'}`}>{loading === currentCat.id ? <Loader2 className="animate-spin" size={16}/> : <Save size={16} className="mr-2"/>} Salvar</Button>
                      <button onClick={() => setDeleteConfirm({type: 'category', id: currentCat.id})} className="h-full w-[52px] bg-red-50 text-red-500 rounded-2xl border border-red-100 active:scale-95 flex items-center justify-center shrink-0"><Trash2 size={20} /></button>
                    </div>
                  </div>
                )}
              </div>
            </section>

            <section className="space-y-4">
              <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2">
                  <Trophy size={18} className="text-green-500" />
                  <h2 className="text-[13px] font-black text-black">Esportes</h2>
                </div>
                <button onClick={() => handleAddNew('sport')} className="p-1.5 bg-green-500 text-white rounded-lg shadow-sm active:scale-90">
                  <Plus size={18} />
                </button>
              </div>

              <div className="bg-white rounded-[2.5rem] p-6 shadow-sm border border-white space-y-6 relative">
                <div className="relative">
                  <button onClick={() => setIsOpenSport(!isOpenSport)} className="w-full h-[60px] bg-gray-50 border border-gray-100 rounded-2xl px-5 flex items-center justify-between text-base font-black text-gray-900 outline-none">
                    <span>{currentSport ? currentSport.name : "Selecionar esporte..."}</span>
                    <ChevronDown size={20} className={`transition-transform ${isOpenSport ? 'rotate-180' : ''}`} />
                  </button>
                  {isOpenSport && (
                    <div className="absolute top-[65px] left-0 right-0 bg-white border border-gray-100 rounded-2xl shadow-xl z-[60] py-2 overflow-hidden max-h-[300px] overflow-y-auto no-scrollbar">
                      {sortedSports.map(s => (
                        <div key={s.id} onClick={() => { setSelectedSportId(s.id); setIsEditingId(false); setIsSportSaved(true); setIsOpenSport(false); }} className={`px-5 py-4 flex items-center justify-between hover:bg-gray-50 active:bg-gray-100 cursor-pointer border-b border-gray-50 last:border-0 ${selectedSportId === s.id ? 'bg-blue-50' : ''}`}>
                          <span className="font-bold text-gray-800">{s.name}</span>
                          <div className="pointer-events-none scale-90">
                            <Toggle id={`list-sport-${s.id}`} checked={s.isActive !== false} onChange={() => {}} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {currentSport && (
                  <div className="space-y-4 pt-4 border-t border-gray-100 animate-in zoom-in">
                    <div className="space-y-2">
                      <label className="text-[10px] font-bold text-gray-400 ml-1">Id do banco (único)</label>
                      <div className="relative">
                        <input type="text" value={currentSport.id} disabled={!isEditingId} onChange={(e) => handleIdChange('sport', currentSport.id, e.target.value)} className="w-full h-[45px] bg-gray-100 border border-gray-200 rounded-xl px-4 font-mono text-xs font-bold text-gray-500 outline-none" />
                        {!isEditingId && <button onClick={() => setIsEditingId(true)} className="absolute right-3 top-1/2 -translate-y-1/2 text-blue-500"><Edit2 size={14}/></button>}
                      </div>
                    </div>
                    
                    <div className="space-y-3">
                      <div className="flex gap-3 items-end">
                        <div className="flex-1 space-y-1">
                          <label className="text-[10px] font-bold text-gray-400 ml-1">Nome visível</label>
                          <input type="text" value={currentSport.name} onChange={(e) => { setSports(prev => prev.map(s => s.id === currentSport.id ? { ...s, name: e.target.value } : s)); setIsSportSaved(false); }} className="w-full h-[52px] bg-white border border-gray-200 rounded-xl px-4 font-black text-sm text-gray-900 focus:outline-none" placeholder="Nome do esporte" />
                        </div>
                        <button onClick={() => { setUploadTarget({ id: currentSport.id, type: 'sport' }); fileInputRef.current?.click(); }} className="w-[52px] h-[52px] bg-white border border-gray-200 rounded-xl flex items-center justify-center text-2xl overflow-hidden shadow-sm shrink-0 active:scale-95">{currentSport.url?.startsWith('http') || currentSport.url?.startsWith('data') ? <img src={currentSport.url} className="w-full h-full object-cover" /> : currentSport.url}</button>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-gray-400 ml-1">Vínculo de categoria</label>
                        <select value={currentSport.group} onChange={(e) => { setSports(prev => prev.map(s => s.id === currentSport.id ? { ...s, group: e.target.value } : s)); setIsSportSaved(false); }} className="w-full h-[45px] bg-gray-50 border border-gray-200 rounded-xl px-4 text-xs font-black text-gray-900">{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-gray-400 ml-1">Motor de regras</label>
                        <select value={currentSport.engine} onChange={(e) => { setSports(prev => prev.map(s => s.id === currentSport.id ? { ...s, engine: e.target.value } : s)); setIsSportSaved(false); }} className="w-full h-[45px] bg-gray-50 border border-gray-200 rounded-xl px-4 text-xs font-black text-gray-900">
                          <option value="tennis">Tênis (15/30/40)</option>
                          <option value="rally">Rally (vôlei/pickleball/mesa)</option>
                          <option value="points-fixed">Points fixos (truco)</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex gap-2 items-center h-[52px] pt-2">
                      <div className="bg-gray-50 px-3 h-full rounded-2xl border border-gray-100 flex items-center gap-2 flex-1 justify-center">
                        <span className="text-[10px] font-bold text-gray-500">Ativo</span>
                        <Toggle id={`toggle-sport-${currentSport.id}`} checked={currentSport.isActive !== false} onChange={(val) => { setSports(prev => prev.map(s => s.id === currentSport.id ? { ...s, isActive: val } : s)); setIsSportSaved(false); }} />
                      </div>
                      <Button onClick={() => handleSaveItem('sport', currentSport)} className={`flex-[2] h-full !rounded-2xl !text-xs shadow-lg transition-colors ${isSportSaved ? '!bg-green-500' : '!bg-yellow-500'}`}>{loading === currentSport.id ? <Loader2 className="animate-spin" size={16}/> : <Save size={16} className="mr-2"/>} Salvar</Button>
                      <button onClick={() => setDeleteConfirm({type: 'sport', id: currentSport.id})} className="h-full w-[52px] bg-red-50 text-red-500 rounded-2xl border border-red-100 active:scale-95 flex items-center justify-center shrink-0"><Trash2 size={20} /></button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}

        {adminTab === 'events' && (
          <AdminEventsPanel
            eventList={eventList}
            editingEvent={editingEvent}
            selectedDashboardEvent={selectedDashboardEvent}
            onSelectDashboardEvent={setSelectedDashboardEvent}
            onBackToTournaments={onBack}
            isLoadingEvents={isLoadingEvents}
            isSavingEvent={isSavingEvent}
            bannerInputRef={bannerInputRef}
            activeSports={sports.filter(s => s.isActive !== false)}
            adminEmail={userProfile?.email}
            adminPin={userProfile?.pin}
            onCreateEvent={handleCreateNewEvent}
            onStartEditEvent={handleStartEditEvent}
            onChangeEditingEvent={(event) => {
              if (event === null) {
                handleGuardedAction(() => {
                  setEditingEvent(null);
                  initialEditingEventSnapshotRef.current = null;
                });
              } else {
                setEditingEvent(event);
              }
            }}
            onSaveEvent={handleSaveEvent}
            onSaveDashboardEvent={handleSaveDashboardEvent}
            onDeleteEvent={(pin) => setDeleteConfirm({ type: 'event', id: pin })}
          />
        )}
        {adminTab === 'comms' && (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
            <AdminCommunicationsPanel appUrl={appUrl} adminProfile={{ name: 'Admin', nickname: 'Administrador', email: 'admin@myplacar.pro', phone: '', pin: 'admin', isProfileComplete: true, isAdmin: true }} />
          </div>
        )}
      </main>

      <AdminHiddenFileInputs
        iconInputRef={fileInputRef}
        importInputRef={fileInputRefImport}
        eventBannerInputRef={bannerInputRef}
        uploadTarget={uploadTarget}
        onIconLoaded={handleIconFileLoaded}
        onImportJson={onImportData}
        onEventBannerLoaded={handleEventBannerLoaded}
      />

    </div>
  );
};
