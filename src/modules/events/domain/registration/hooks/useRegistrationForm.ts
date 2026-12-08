/**
 * Hook: useRegistrationForm
 *
 * Gerencia o estado completo do formulário de inscrição de atletas em torneios,
 * incluindo fluxo em steps, validações em tempo real de cada etapa e
 * cálculo financeiro automatizado (via pricingEngine e vacancyCalculator).
 *
 * @see docs/PLANO_REFATORACAO_INSCRICOES_TORNEIO.md — Fase 3
 */

import { useState, useMemo, useCallback, useEffect } from 'react';
import {
  type TournamentEvent,
  type TournamentEntry,
  type TournamentPair,
  type EventCategory,
  type CategoryPartnerInfo,
  isSimplifiedRegistrationEvent,
  resolveTeamFormationMode,
} from '@modules/events/types';
import type {
  RegistrationStep,
  RegistrationFormData,
  PricingCalculationResult,
} from '../types';
import { calculateRegistrationPrice } from '../engine/pricingEngine';
import { calculateCategoryVacancy, buildCategoryOccupancyCountMap, buildCategoryGenderOccupancyCountMap } from '../engine/vacancyCalculator';
import { isPreDefinedTeamDraw, requiresPartnerDetails as shouldRequirePartnerDetails } from '../engine/partnerRequirements';

export interface UseRegistrationFormOptions {
  event: TournamentEvent;
  entry?: Partial<TournamentEntry>;
  liveEntries?: TournamentEntry[];
  mode?: 'admin' | 'user';
  initialStep?: RegistrationStep;
  isNew?: boolean;
  readOnly?: boolean;
}

export interface UseRegistrationFormResult {
  currentStep: RegistrationStep;
  goToStep: (step: RegistrationStep) => void;
  goToNextStep: () => boolean;
  goToPrevStep: () => void;
  formData: RegistrationFormData;
  updateField: <K extends keyof RegistrationFormData>(field: K, value: RegistrationFormData[K]) => void;
  toggleCategory: (categoryId: string) => void;
  updateCategoryPartner: (categoryId: string, partner: CategoryPartnerInfo) => void;
  removeCategoryPartner: (categoryId: string) => void;
  pricing: PricingCalculationResult;
  categoryVacancyMap: Record<string, ReturnType<typeof calculateCategoryVacancy>>;
  availableCategories: EventCategory[];
  isTeamDrawPreDefined: boolean;
  requiresPartnerDetails: boolean;
  isSimplified: boolean;
  nameConflictWarning: string | null;
  emailConflictWarning: string | null;
  conflictingCategoryIds: string[];
  groupConflictCategoryIds: string[];
  isStepValid: (step: RegistrationStep) => { isValid: boolean; error?: string };
  canProceedToNext: boolean;
  getSubmissionEntry: () => TournamentEntry;
  /** Retorna o TournamentEntry do parceiro inscrito no e-mail informado no evento */
  getPartnerEntryForCategory: (categoryId: string, partnerEmail: string) => TournamentEntry | undefined;
  /** Retorna o TournamentPair do atleta na categoria (se já formado) */
  getPairForCategory: (categoryId: string) => TournamentPair | undefined;
  /** Retorna o TournamentPair do e-mail do parceiro na categoria (se já formado) */
  getPairForEmailInCategory: (targetEmail: string, categoryId: string) => TournamentPair | undefined;
}

export function useRegistrationForm({
  event,
  entry = {},
  liveEntries = [],
  mode = 'user',
  initialStep = 'identity',
  isNew = false,
  readOnly = false,
}: UseRegistrationFormOptions): UseRegistrationFormResult {
  const isAdmin = mode === 'admin';

  // ─── Estado do Formulário ──────────────────────────────────────────────────
  const [currentStep, setCurrentStep] = useState<RegistrationStep>(initialStep);
  const [formData, setFormData] = useState<RegistrationFormData>(() => ({
    registrationId: entry.registrationId,
    pin: entry.pin || '',
    name: entry.name || '',
    nickname: entry.nickname || '',
    email: entry.email || '',
    phone: entry.phone || '',
    shirtSize: entry.shirtSize || 'M',
    gender: entry.gender || 'M',
    categoryIds: entry.categoryIds || [],
    categoryPartners: entry.categoryPartners ? { ...entry.categoryPartners } : {},
    regulationAccepted: typeof entry.regulationAccepted === 'boolean' ? entry.regulationAccepted : true,
  }));

  // Sincroniza se a inscrição existente for carregada ou atualizada com aceite prévio
  useEffect(() => {
    const isAccepted = typeof entry.regulationAccepted === 'boolean' ? entry.regulationAccepted : true;
    setFormData((prev) => ({
      ...prev,
      regulationAccepted: isAccepted,
    }));
  }, [entry.regulationAccepted]);

  // Sincroniza formData caso os dados da inscrição (entry) sejam atualizados externamente
  useEffect(() => {
    if (entry.email || entry.pin || entry.name || entry.nickname) {
      setFormData((prev) => ({
        ...prev,
        pin: entry.pin ?? prev.pin,
        name: entry.name ?? prev.name,
        nickname: entry.nickname ?? prev.nickname,
        email: entry.email ?? prev.email,
        phone: entry.phone ?? prev.phone,
        gender: entry.gender ?? prev.gender,
        shirtSize: entry.shirtSize ?? prev.shirtSize,
        categoryIds: entry.categoryIds ?? prev.categoryIds,
        registrationId: entry.registrationId ?? prev.registrationId,
      }));
    }
  }, [
    entry.email,
    entry.pin,
    entry.name,
    entry.nickname,
    entry.phone,
    entry.gender,
    entry.shirtSize,
    entry.categoryIds,
    entry.registrationId,
  ]);

  // ─── Detecção do Método de Formação de Duplas e Tipo de Inscrição ──────────
  const isTeamDrawPreDefined = isPreDefinedTeamDraw(event.teamDrawType);
  const isSimplified = isSimplifiedRegistrationEvent(event);

  // ─── Unicidade do Apelido / Nome como quer ser chamado por Categoria ────────
  const conflictingCategoryIds = useMemo(() => {
    const trimmed = formData.nickname.trim().toLowerCase();
    if (!trimmed) return [];
    const currentEmail = (formData.email || entry.email || '').toLowerCase().trim();
    const currentPin = (entry.pin || '').toUpperCase().trim();

    const ids: string[] = [];
    for (const cat of event.categories || []) {
      const conflict = liveEntries.some((other) => {
        const otherEmail = (other.email || '').toLowerCase().trim();
        const otherPin = (other.pin || '').toUpperCase().trim();
        const isSelf = (currentEmail && otherEmail === currentEmail) || (currentPin && otherPin === currentPin);
        if (isSelf) return false;
        const otherName = (other.nickname || other.name || '').trim().toLowerCase();
        return otherName === trimmed && (other.categoryIds || []).includes(cat.id);
      });
      if (conflict) {
        ids.push(cat.id);
      }
    }
    return ids;
  }, [formData.nickname, formData.email, entry.email, entry.pin, liveEntries, event.categories]);

  const nameConflictWarning = useMemo(() => {
    const trimmed = formData.nickname.trim().toLowerCase();
    if (!trimmed) return null;

    // Se já selecionou categoria(s)
    if (formData.categoryIds.length > 0) {
      const conflictCatId = formData.categoryIds.find((id) => conflictingCategoryIds.includes(id));
      if (conflictCatId) {
        const cat = (event.categories || []).find((c) => c.id === conflictCatId);
        return `Já existe um participante com o nome "${formData.nickname.trim()}" na categoria ${cat?.name || 'selecionada'}. Por favor, troque ou complemente o nome.`;
      }
    } else if (conflictingCategoryIds.length > 0) {
      const catNames = (event.categories || [])
        .filter((c) => conflictingCategoryIds.includes(c.id))
        .map((c) => c.name)
        .join(', ');
      return `O nome "${formData.nickname.trim()}" já está em uso na categoria ${catNames}. Se você for disputar essa categoria, troque ou complemente o nome.`;
    }
    return null;
  }, [formData.nickname, formData.categoryIds, conflictingCategoryIds, event.categories]);

  // ─── Unicidade do E-mail por Evento ─────────────────────────────────────────
  const emailConflictWarning = useMemo(() => {
    const cleanEmail = (formData.email || '').trim().toLowerCase();
    if (!cleanEmail || cleanEmail.includes('@simplificada.local')) return null;

    const currentPin = (entry.pin || formData.pin || '').toUpperCase().trim();
    const currentRegistrationId = entry.registrationId || formData.registrationId;

    const conflict = liveEntries.some((other) => {
      const otherEmail = (other.email || '').trim().toLowerCase();
      if (!otherEmail || otherEmail !== cleanEmail) return false;

      const otherPin = (other.pin || '').toUpperCase().trim();
      const isSamePin = Boolean(currentPin && otherPin && currentPin === otherPin);
      const otherRegId = other.registrationId;
      const isSameRegId = Boolean(currentRegistrationId && otherRegId && currentRegistrationId === otherRegId);

      if (isSamePin || isSameRegId) return false;

      const isCancelled = Boolean(other.disabled || other.paymentStatus === 'Cancelado');
      if (isCancelled) return false;

      return true;
    });

    if (conflict) {
      return 'Já existe uma inscrição com este e-mail neste evento.';
    }
    return null;
  }, [formData.email, formData.pin, entry.pin, entry.registrationId, formData.registrationId, liveEntries]);

  const requiresPartnerDetails = useMemo(
    () => shouldRequirePartnerDetails(event.teamDrawType, event.categories || [], formData.categoryIds),
    [event.categories, event.teamDrawType, formData.categoryIds]
  );
  const teamFormationMode = resolveTeamFormationMode(event);
  const canFormTeamAtRegistration = teamFormationMode === 'registration' || teamFormationMode === 'registration_and_event';
  const stepOrder = useMemo<RegistrationStep[]>(
    () => requiresPartnerDetails || canFormTeamAtRegistration
      ? ['identity', 'information', 'categories', 'partners', 'payment', 'confirmation']
      : ['identity', 'information', 'categories', 'payment', 'confirmation'],
    [requiresPartnerDetails, canFormTeamAtRegistration]
  );

  useEffect(() => {
    if (!requiresPartnerDetails && !canFormTeamAtRegistration && currentStep === 'partners') {
      setCurrentStep('payment');
    }
  }, [currentStep, requiresPartnerDetails, canFormTeamAtRegistration]);

  // ─── Filtragem de Categorias por Gênero do Atleta ───────────────────────────
  const availableCategories = useMemo(() => {
    const all = event.categories || [];
    return all.filter((cat) => {
      // Se não tiver restrição de gênero informada, exibe para todos
      if (!cat.gender1 && !cat.gender2) return true;
      // Exibe se o gênero do atleta for compatível com qualquer uma das vagas da dupla
      return cat.gender1 === formData.gender || cat.gender2 === formData.gender;
    });
  }, [event.categories, formData.gender]);

  // Se o gênero mudar, remove seleções de categorias incompatíveis
  const handleUpdateField = useCallback(
    <K extends keyof RegistrationFormData>(field: K, value: RegistrationFormData[K]) => {
      if (readOnly) return;
      if (field === 'gender') {
        const newGender = value as 'M' | 'F';
        setFormData((prev) => {
          const validCatIds = (event.categories || [])
            .filter((cat) => !cat.gender1 && !cat.gender2 || cat.gender1 === newGender || cat.gender2 === newGender)
            .map((c) => c.id);
          const nextCategoryIds = prev.categoryIds.filter((id) => validCatIds.includes(id));
          return {
            ...prev,
            gender: newGender,
            categoryIds: nextCategoryIds,
          };
        });
        return;
      }
      setFormData((prev) => ({ ...prev, [field]: value }));
    },
    [event.categories, readOnly]
  );

  // ─── Motor de Preço ────────────────────────────────────────────────────────
  const pricing = useMemo(
    () => calculateRegistrationPrice(formData.categoryIds, event, isAdmin),
    [formData.categoryIds, event, isAdmin]
  );

  // ─── Vagas e Confirmações por Categoria ────────────────────────────────────
  const occupancyCountMap = useMemo(
    () => buildCategoryOccupancyCountMap(liveEntries),
    [liveEntries]
  );

  const genderOccupancyCountMap = useMemo(
    () => buildCategoryGenderOccupancyCountMap(liveEntries),
    [liveEntries]
  );

  const categoryVacancyMap = useMemo(() => {
    const map: Record<string, ReturnType<typeof calculateCategoryVacancy>> = {};
    const categories = event.categories || [];
    const gender = formData.gender || entry.gender;
    for (const cat of categories) {
      const isAlreadyInEntry = (entry.categoryIds || []).includes(cat.id);
      const occupied = occupancyCountMap[cat.id] || 0;
      const genderOccupied = gender ? (genderOccupancyCountMap[cat.id]?.[gender as 'M' | 'F'] || 0) : undefined;
      map[cat.id] = calculateCategoryVacancy(cat, occupied, isAlreadyInEntry, gender, genderOccupied);
    }
    return map;
  }, [event.categories, entry.categoryIds, entry.gender, formData.gender, occupancyCountMap, genderOccupancyCountMap]);

  const groupConflictCategoryIds = useMemo(() => {
    const categories = event.categories || [];
    const currentEmail = (formData.email || entry.email || '').trim().toLowerCase();
    const currentPin = (entry.pin || '').trim().toUpperCase();
    const alreadyRegisteredGroupNames = new Set<string>();

    liveEntries.forEach((other) => {
      const sameEmail = currentEmail && (other.email || '').trim().toLowerCase() === currentEmail;
      const samePin = currentPin && (other.pin || '').trim().toUpperCase() === currentPin;
      const isCurrentEntry = sameEmail || samePin;
      if (!isCurrentEntry) return;
      (other.categoryIds || []).forEach((categoryId) => {
        if ((entry.categoryIds || []).includes(categoryId)) return;
        const group = categories.find((category) => category.id === categoryId)?.categoryGroup;
        if (group) alreadyRegisteredGroupNames.add(group);
      });
    });

    const selectedGroups = new Set(
      categories
        .filter((category) => formData.categoryIds.includes(category.id) && category.categoryGroup)
        .map((category) => category.categoryGroup as string)
    );
    return categories
      .filter((category) => category.categoryGroup && (selectedGroups.has(category.categoryGroup) || alreadyRegisteredGroupNames.has(category.categoryGroup)))
      .filter((category) => !formData.categoryIds.includes(category.id))
      .map((category) => category.id);
  }, [event.categories, formData.categoryIds, formData.email, entry.email, entry.pin, entry.categoryIds, liveEntries]);

  // ─── Seleção de Categorias ─────────────────────────────────────────────────
  const toggleCategory = useCallback((categoryId: string) => {
    if (readOnly) return;
    setFormData((prev) => {
      const exists = prev.categoryIds.includes(categoryId);
      if (!exists && groupConflictCategoryIds.includes(categoryId)) return prev;
      const nextCategoryIds = exists
        ? prev.categoryIds.filter((id) => id !== categoryId)
        : [...prev.categoryIds, categoryId];

      const nextCategoryPartners = { ...prev.categoryPartners };
      if (exists) {
        delete nextCategoryPartners[categoryId];
      }

      return {
        ...prev,
        categoryIds: nextCategoryIds,
        categoryPartners: nextCategoryPartners,
      };
    });
  }, [groupConflictCategoryIds, readOnly]);

  const updateCategoryPartner = useCallback((categoryId: string, partner: CategoryPartnerInfo) => {
    if (readOnly) return;
    setFormData((prev) => ({
      ...prev,
      categoryPartners: {
        ...prev.categoryPartners,
        [categoryId]: partner,
      },
    }));
  }, [readOnly]);

  const removeCategoryPartner = useCallback((categoryId: string) => {
    if (readOnly) return;
    setFormData((prev) => {
      const nextPartners = { ...prev.categoryPartners };
      delete nextPartners[categoryId];
      return { ...prev, categoryPartners: nextPartners };
    });
  }, [readOnly]);

  // ─── Validações por Etapa ──────────────────────────────────────────────────
  const isStepValid = useCallback(
    (step: RegistrationStep): { isValid: boolean; error?: string } => {
      if (step === 'identity') {
        if (!formData.nickname.trim()) return { isValid: false, error: 'O nome como quer ser chamado é obrigatório.' };
        if (!isSimplified) {
          if (!formData.name.trim()) return { isValid: false, error: 'O nome completo é obrigatório.' };
          if (!formData.email.trim()) return { isValid: false, error: 'O e-mail é obrigatório.' };
          const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
          if (!emailRegex.test(formData.email.trim())) {
            return { isValid: false, error: 'Informe um e-mail válido.' };
          }
          if (emailConflictWarning) {
            return { isValid: false, error: emailConflictWarning };
          }
          const cleanPhone = (formData.phone || '').replace(/\D/g, '');
          if (!cleanPhone || cleanPhone.length < 10) {
            return { isValid: false, error: 'O WhatsApp é obrigatório com DDD (mínimo 10 dígitos).' };
          }
        } else {
          if (formData.email.trim()) {
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (!emailRegex.test(formData.email.trim())) {
              return { isValid: false, error: 'Informe um e-mail válido.' };
            }
            if (emailConflictWarning) {
              return { isValid: false, error: emailConflictWarning };
            }
          }
        }
        if (formData.categoryIds.length > 0 && nameConflictWarning) {
          return { isValid: false, error: nameConflictWarning };
        }
        return { isValid: true };
      }

      if (step === 'information') {
        if (!formData.regulationAccepted) {
          return { isValid: false, error: 'Você precisa ler e concordar com o regulamento e regras de participação do torneio para continuar.' };
        }
        return { isValid: true };
      }

      if (step === 'categories') {
        if (formData.categoryIds.length === 0) {
          return { isValid: false, error: 'Selecione pelo menos uma categoria.' };
        }
        const hasConflictInSelected = formData.categoryIds.some((catId) => conflictingCategoryIds.includes(catId));
        if (hasConflictInSelected) {
          const conflictingCat = (event.categories || []).find((c) => conflictingCategoryIds.includes(c.id));
          return {
            isValid: false,
            error: `Já existe um participante com o nome "${formData.nickname.trim()}" na categoria ${conflictingCat?.name || 'selecionada'}. Por favor, volte ao passo anterior e troque ou complemente o nome.`,
          };
        }
        const selectedCategoryGroups = (event.categories || [])
          .filter((category) => formData.categoryIds.includes(category.id) && category.categoryGroup)
          .map((category) => category.categoryGroup as string);
        if (new Set(selectedCategoryGroups).size !== selectedCategoryGroups.length) {
          return { isValid: false, error: 'Selecione apenas uma categoria de cada grupo.' };
        }
        const selectedBlockedCategory = formData.categoryIds.find((categoryId) => groupConflictCategoryIds.includes(categoryId));
        if (selectedBlockedCategory) {
          const group = (event.categories || []).find((category) => category.id === selectedBlockedCategory)?.categoryGroup;
          return { isValid: false, error: `Você já está inscrito em outra categoria do grupo ${group || 'selecionado'}.` };
        }
        for (const catId of formData.categoryIds) {
          const vacancy = categoryVacancyMap[catId];
          if (vacancy?.isFull) {
            const catName = (event.categories || []).find((c) => c.id === catId)?.name || 'selecionada';
            return { isValid: false, error: `Vagas esgotadas na categoria ${catName}.` };
          }
        }
        return { isValid: true };
      }

      if (step === 'partners') {
        if (!requiresPartnerDetails) {
          return { isValid: true };
        }

        const categories = event.categories || [];
        for (const catId of formData.categoryIds) {
          const cat = categories.find((c) => c.id === catId);
          if (cat && cat.format === 'Duplas' && cat.requiresPartner !== false) {
            const partner = formData.categoryPartners[catId];
            if (!partner || !partner.name?.trim() || !partner.email?.trim()) {
              return {
                isValid: false,
                error: `Preencha o e-mail e o nome do parceiro(a) para a categoria ${cat.name}.`,
              };
            }
          }
        }
        return { isValid: true };
      }

      return { isValid: true };
    },
    [formData, isSimplified, nameConflictWarning, emailConflictWarning, conflictingCategoryIds, groupConflictCategoryIds, categoryVacancyMap, event.categories, event.regulationUrl, requiresPartnerDetails]
  );

  const canProceedToNext = useMemo(() => isStepValid(currentStep).isValid, [currentStep, isStepValid]);

  // ─── Navegação entre Steps ─────────────────────────────────────────────────
  const goToStep = useCallback(
    (target: RegistrationStep) => {
      if (!readOnly) {
        const targetIndex = stepOrder.indexOf(target);
        const currentIndex = stepOrder.indexOf(currentStep);
        if (targetIndex > currentIndex) {
          if (!isStepValid(currentStep).isValid) return;
          if (isNew) {
            for (let i = currentIndex; i < targetIndex; i++) {
              if (!isStepValid(stepOrder[i]).isValid) return;
            }
          }
        }
      }
      setCurrentStep(target);
    },
    [currentStep, isNew, isStepValid, readOnly, stepOrder]
  );

  const goToNextStep = useCallback((): boolean => {
    const currentIndex = stepOrder.indexOf(currentStep);
    if (!readOnly && !isStepValid(currentStep).isValid) return false;
    if (currentIndex < stepOrder.length - 1) {
      setCurrentStep(stepOrder[currentIndex + 1]);
      return true;
    }
    return false;
  }, [currentStep, isStepValid, readOnly, stepOrder]);

  const goToPrevStep = useCallback(() => {
    const currentIndex = stepOrder.indexOf(currentStep);
    if (currentIndex > 0) {
      setCurrentStep(stepOrder[currentIndex - 1]);
    }
  }, [currentStep, stepOrder]);

  // ─── Objeto Final para Submissão ───────────────────────────────────────────
  const getSubmissionEntry = useCallback((): TournamentEntry => {
    const finalNickname = formData.nickname.trim();
    const finalName = formData.name.trim() || finalNickname;
    const finalGender = formData.gender || 'M';
    const fallbackEmail = isSimplified
      ? `${finalNickname.toLowerCase().replace(/[^a-z0-9]/g, '') || 'atleta'}_${Date.now().toString(36)}@simplificada.local`
      : '';
    const finalEmail = formData.email.trim() || entry.email || fallbackEmail;
    const finalPin = formData.pin?.trim() || entry.pin || (isSimplified ? `SIMP${Math.random().toString(36).slice(2, 7).toUpperCase()}` : '');

    return {
      ...(entry as TournamentEntry),
      name: finalName,
      nickname: finalNickname,
      email: finalEmail,
      pin: finalPin,
      phone: formData.phone.trim(),
      shirtSize: formData.shirtSize,
      gender: finalGender,
      categoryIds: formData.categoryIds,
      categoryPartners: formData.categoryPartners,
      dueAmount: pricing.dueAmount,
      paymentStatus: (pricing.isFree && entry.paymentStatus !== 'Cancelado')
        ? 'Confirmado'
        : (entry.paymentStatus || (pricing.isFree ? 'Confirmado' : 'Pendente')),
      registrationId: formData.registrationId,
      joinedAt: entry.joinedAt || Date.now(),
      regulationAccepted: formData.regulationAccepted,
      regulationAcceptedAt: formData.regulationAccepted
        ? (entry.regulationAcceptedAt || Date.now())
        : undefined,
      isSimplified: isSimplified || Boolean(entry.isSimplified),
    };
  }, [entry, formData, pricing.dueAmount, pricing.isFree, isSimplified]);

  // ─── Helpers de Formação de Time ───────────────────────────────────────────
  const getPairForCategory = useCallback((categoryId: string): TournamentPair | undefined => {
    const entryEmail = (entry.email || '').toLowerCase().trim();
    const entryPin = (entry.pin || '').toUpperCase().trim();
    return (event.pairs || []).find((pair) => {
      const isEntryPair =
        (entryEmail && (pair.p1.email.toLowerCase().trim() === entryEmail || pair.p2.email.toLowerCase().trim() === entryEmail)) ||
        (entryPin && (pair.p1.pin?.toUpperCase().trim() === entryPin || pair.p2.pin?.toUpperCase().trim() === entryPin));
      if (!isEntryPair) return false;
      return (
        pair.categoryId === categoryId ||
        (!pair.categoryId &&
          (pair.p1.categoryIds?.includes(categoryId) || pair.p2.categoryIds?.includes(categoryId)))
      );
    });
  }, [event.pairs, entry.email, entry.pin]);

  const getPairForEmailInCategory = useCallback((targetEmail: string, categoryId: string): TournamentPair | undefined => {
    const normalized = targetEmail.toLowerCase().trim();
    if (!normalized) return undefined;
    return (event.pairs || []).find((pair) => {
      const isTargetPair =
        pair.p1.email.toLowerCase().trim() === normalized ||
        pair.p2.email.toLowerCase().trim() === normalized;
      if (!isTargetPair) return false;
      return (
        pair.categoryId === categoryId ||
        (!pair.categoryId &&
          (pair.p1.categoryIds?.includes(categoryId) || pair.p2.categoryIds?.includes(categoryId)))
      );
    });
  }, [event.pairs]);

  const getPartnerEntryForCategory = useCallback((categoryId: string, partnerEmail: string): TournamentEntry | undefined => {
    const normalizedPartner = partnerEmail.toLowerCase().trim();
    const normalizedSelf = (formData.email || entry.email || '').toLowerCase().trim();
    if (!normalizedPartner) return undefined;
    return liveEntries.find((candidate) =>
      candidate.email.toLowerCase().trim() === normalizedPartner &&
      candidate.email.toLowerCase().trim() !== normalizedSelf &&
      (candidate.categoryIds || []).includes(categoryId)
    );
  }, [liveEntries, formData.email, entry.email]);

  return {
    currentStep,
    goToStep,
    goToNextStep,
    goToPrevStep,
    formData,
    updateField: handleUpdateField,
    toggleCategory,
    updateCategoryPartner,
    removeCategoryPartner,
    pricing,
    categoryVacancyMap,
    availableCategories,
    isTeamDrawPreDefined,
    requiresPartnerDetails,
    isSimplified,
    nameConflictWarning,
    emailConflictWarning,
    conflictingCategoryIds,
    groupConflictCategoryIds,
    isStepValid,
    canProceedToNext,
    getSubmissionEntry,
    getPartnerEntryForCategory,
    getPairForCategory,
    getPairForEmailInCategory,
  };
}
