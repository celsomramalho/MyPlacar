export * from './domain/rules/eventMatchRules';
import { getPhaseCategory, type EventSportRules } from './domain/rules/eventMatchRules';

/** Status de pagamento de uma inscrição */
export type PaymentStatus =
  | 'Pendente'
  | 'Aguardando Confirmação'
  | 'Confirmado'
  | 'Pago'
  | 'Isento'
  | 'Recusado'
  | 'A devolver'
  | 'Devolvido'
  | 'Cancelado';

export interface TournamentPair {
  id: string;
  p1: TournamentEntry;
  p2: TournamentEntry;
  /** Category and event-wide display number assigned when the team is formed. */
  categoryId?: string;
  teamNumber?: number;
  teamCode?: string;
  bracket?: 1 | 2;
  bracketOrder?: number;
}

export const minifyEntryForPair = (entry: Partial<TournamentEntry>): TournamentEntry => ({
  email: entry.email || '',
  name: entry.name || '',
  nickname: entry.nickname || entry.name || '',
  pin: entry.pin || '',
  joinedAt: entry.joinedAt || 0,
  gender: entry.gender || 'M',
  categoryIds: entry.categoryIds || [],
  registrationId: entry.registrationId,
  shirtSize: entry.shirtSize || 'M',
  phone: entry.phone || '',
  checkedIn: !!entry.checkedIn,
  checkInDate: entry.checkInDate,
  checkInDates: entry.checkInDates,
  disabled: !!entry.disabled,
  disabledReason: entry.disabledReason || '',
});

export const minifyPairForStorage = (pair: TournamentPair): TournamentPair => ({
  id: pair.id,
  p1: minifyEntryForPair(pair.p1),
  p2: minifyEntryForPair(pair.p2),
  categoryId: pair.categoryId,
  teamNumber: pair.teamNumber,
  teamCode: pair.teamCode,
  bracket: pair.bracket,
  bracketOrder: pair.bracketOrder,
});

/**
 * Ordena os participantes da dupla para que, em times mistos (mulher e homem),
 * a mulher (gender === 'F') seja sempre p1 (primeiro nome) e o homem (gender === 'M') seja sempre p2.
 */
export const orderPairEntriesForMixed = (
  entry1: TournamentEntry,
  entry2: TournamentEntry,
): [TournamentEntry, TournamentEntry] => {
  if (entry1.gender === 'M' && entry2.gender === 'F') {
    return [entry2, entry1];
  }
  return [entry1, entry2];
};

export interface MatchSetScore {
  p1?: number | null;
  p2?: number | null;
  /** Current game points for the live score (0/15/30/40/Ad or tie-break points). */
  gameP1?: string;
  gameP2?: string;
  inProgress?: boolean;
}

export interface TournamentMatch {
  id: string;
  matchNumber?: number;
  matchCode?: string;
  categoryId?: string;
  phase?: 'chave1' | 'chave2' | 'semifinal' | 'final' | '3lugar' | string;
  pair1Id?: string;
  pair2Id?: string;
  pair1Label?: string;
  pair2Label?: string;
  pair1?: TournamentPair;
  pair2?: TournamentPair;
  status: 'waiting' | 'live' | 'finished';
  /** Partida finalizada aberta temporariamente para correção do placar, sem entrar ao vivo. */
  scoreCorrectionOpen?: boolean;
  /** Indica que o tempo desta partida foi acompanhado pelo fluxo Gerenciar fila. */
  queueTimingTracked?: boolean;
  result?: string;
  scores?: MatchSetScore[];
  /** 0/2 = team 1 serves, 1/3 = team 2 serves; 2/3 indicate partner order. */
  servingOrderOffset?: number;
  serveOrderP1Reversed?: boolean;
  serveOrderP2Reversed?: boolean;
  /** Configuração inicial de saque confirmada ao iniciar a partida, preservada para o reset do placar. */
  initialServingOrderOffset?: number;
  initialServeOrderP1Reversed?: boolean;
  initialServeOrderP2Reversed?: boolean;
  winnerPairId?: string;
  loserPairId?: string;
  ownerPin?: string;
  matchId?: string;
  court?: string;
  order?: number;
  frozen?: boolean;
  startedAt?: string;
  /** Início da ocupação contínua da quadra, incluindo aquecimento e preparação. */
  courtStartedAt?: string;
  /** Horário do primeiro ponto da partida, independente do início de ocupação da quadra. */
  scoreStartedAt?: string;
  /** Tempo decorrido da quadra até o encerramento, usado para estimar a fila. */
  courtDurationMinutes?: number;
  /** Tempo decorrido do primeiro ponto até o encerramento. */
  scoreFinishedAt?: string;
  /** Etapa operacional da partida na quadra. Partidas antigas sem este campo são tratadas como partida em andamento. */
  courtStage?: 'warmup' | 'serve_draw' | 'match';
  warmupStartedAt?: string;
  /** Tempo de aquecimento escolhido para esta partida, em minutos; nunca supera o padrão do esporte. */
  warmupMinutesOverride?: number;
  finishedAt?: string;
  durationMinutes?: number;
  matchDate?: string; // Data da partida no formato YYYY-MM-DD
}

export interface TournamentConfig {
  sportType: string;
  sets: 1 | 3 | 5;
  gamesPerSet: number;
  noAd: boolean;
  isLocked: boolean;
}

export interface Super8PredictorSettings {
  initialMu: number;
  initialSigma: number;
  beta: number;
  tau: number;
  weakPartnerPenalty: number;
  simulations: number;
  winningScoreWeights: {
    4: number;
    5: number;
    6: number;
    7: number;
  };
}

export interface Super8PredictorSettingsByFormat {
  rotating: Super8PredictorSettings;
  fixed: Super8PredictorSettings;
}

export type EventStatusOption =
  | 'Em configuração'
  | 'Inscrições abertas'
  | 'Inscrições encerradas'
  | 'Pronto para check-in'
  | 'Pronto para sorteio'
  | 'Em andamento'
  | 'Finalizado'
  | 'Cancelado';

export const EVENT_STATUS_OPTIONS: EventStatusOption[] = [
  'Em configuração',
  'Inscrições abertas',
  'Inscrições encerradas',
  'Pronto para check-in',
  'Pronto para sorteio',
  'Em andamento',
  'Finalizado',
  'Cancelado',
];

export type EventTypeOption =
  | 'Chave classificatória'
  | 'Chave mata-mata'
  | 'Super 8'
  | 'Super 8 individual'
  | 'Super 8 duplas'
  | 'Ranking';

export const EVENT_TYPE_OPTIONS: EventTypeOption[] = [
  'Chave classificatória',
  'Chave mata-mata',
  'Super 8 individual',
  'Super 8 duplas',
  'Ranking',
];

export interface PlayerStanding {
  entry: TournamentEntry;
  played: number;
  wins: number;
  losses: number;
  points?: number;
  gamesWon: number;
  gamesLost: number;
  gamesDiff: number;
  rank?: number;
  tieBreakNote?: string;
  isTiedWithOthers?: boolean;
  isTechnicalTie?: boolean;
}

export type TechnicalTieBreakOption =
  | 'Rank compartilhado'
  | 'Rank Compartilhado'
  | 'Alfabético'
  | 'Sorteio';

export const TECHNICAL_TIE_BREAK_OPTIONS: TechnicalTieBreakOption[] = [
  'Rank compartilhado',
  'Alfabético',
  'Sorteio',
];

export interface Super8StandingsOptions {
  scoringMode?: 'wins' | 'rankingPoints';
  technicalTieBreak?: TechnicalTieBreakOption;
  drawWinners?: string[];
  /**
   * Quando false (padrão em Super 8 individual), omite o critério legado de % de games.
   * Mantido true apenas para formatos legados (Ranking / Super 8 duplas).
   */
  includeGamesPctTieBreak?: boolean;
}

export type DrawTypeOption =
  | 'Manual'
  | 'Sistema';

export const DRAW_TYPE_OPTIONS: DrawTypeOption[] = [
  'Manual',
  'Sistema',
];

export type TeamDrawTypeOption =
  | 'Manual'
  | 'Sistema'
  | 'Pré definida';

export const TEAM_DRAW_TYPE_OPTIONS: TeamDrawTypeOption[] = [
  'Manual',
  'Sistema',
  'Pré definida',
];

export type EventPaymentTypeOption = 'manual' | 'mercadopago';

export const EVENT_PAYMENT_TYPE_OPTIONS: Array<{ value: EventPaymentTypeOption; label: string }> = [
  { value: 'manual', label: 'Manual' },
  { value: 'mercadopago', label: 'Automático (Mercado Pago)' },
];

export type EventRegistrationTypeOption = 'App' | 'Simplificada';

export const EVENT_REGISTRATION_TYPE_OPTIONS: EventRegistrationTypeOption[] = [
  'App',
  'Simplificada',
];

export const isSimplifiedRegistrationEvent = (event?: Partial<TournamentEvent> | null): boolean => {
  return String(event?.registrationType || '').trim().toLowerCase() === 'simplificada';
};

export const isSimplifiedEntry = (
  entry?: Partial<TournamentEntry> | null,
  event?: Partial<TournamentEvent> | null
): boolean => {
  if (!entry) return false;
  if (entry.isSimplified === true) return true;
  const pinUpper = (entry.pin || '').toUpperCase();
  if (pinUpper.startsWith('TEMP') || pinUpper.startsWith('SIMP')) return true;
  if (entry.email?.toLowerCase().includes('@simplificada.local')) return true;
  if (isSimplifiedRegistrationEvent(event)) {
    if (!entry.email || pinUpper.startsWith('TEMP') || pinUpper.startsWith('SIMP')) {
      return true;
    }
  }
  return false;
};

export interface EventCategory {
  id: string;
  name: string;
  description?: string;
  format: 'Simples' | 'Duplas';
  /** Configuração padrão de formação das duplas nesta categoria. */
  duplaType?: 'Fixo' | 'Livre';
  /** Substituições por fase; fases sem valor usam duplaType (padrão: Fixo). */
  phaseDuplaTypes?: Partial<Record<'groups' | 'playoffs' | 'semifinal' | 'final', 'Fixo' | 'Livre'>>;
  priority: number;
  /** Adia a entrada na fila até a conclusão de rodadas de outra categoria. */
  prioritySchedule?: { afterCategoryId: string; afterCompletedRounds: number };
  sportId: string;
  sportName?: string;
  abbreviation: string;
  /** Grupo opcional para impedir que o mesmo atleta dispute categorias incompatíveis. */
  categoryGroup?: string;
  gamesPerSet?: number;
  gender1?: 'M' | 'F';
  gender2?: 'M' | 'F';
  maxPlayers?: number;
  /** Data de início da categoria no formato ISO (AAAA-MM-DD). */
  startDate?: string;
  /** Hora inicial da categoria no formato HH:mm. */
  startTime?: string;
  /** Ordem/ganhadores do sorteio manual para desempate técnico (pins/emails dos inscritos) */
  technicalTieDrawWinners?: string[];
  /** Critério aplicado após os critérios matemáticos quando há empate técnico. */
  technicalTieBreak?: TechnicalTieBreakOption;
  /**
   * Exige que o atleta informe o parceiro na inscrição (apenas para categorias com format === 'Duplas').
   * Quando `false`, o bloco de parceiro é ocultado na inscrição. Padrão: `true`.
   */
  requiresPartner?: boolean;
  /** Alvo da pontuação na classificação: 'Inscrito' (individual/rotativo) ou 'Time' (dupla fixa). */
  scoreTarget?: 'Inscrito' | 'Time';
}

/** Resolve a categoria de dupla para a fase, preservando Fixo como padrão legado. */
export const resolveCategoryDuplaType = (
  category: Pick<EventCategory, 'duplaType' | 'phaseDuplaTypes'> | undefined,
  phase?: string
): 'Fixo' | 'Livre' => {
  const phaseCategory = getPhaseCategory(phase);
  return category?.phaseDuplaTypes?.[phaseCategory] ?? category?.duplaType ?? 'Fixo';
};

export interface EventSponsor {
  id: string;
  name: string;
  instagram?: string;
  logoUrl?: string;
  obs1?: string;
  obs2?: string;
  createdAt?: number;
}

export interface EventRafflePrize {
  id: string;
  name: string;
  quantity: number;
  imageUrl?: string;
  gender?: 'M' | 'F' | 'both';
  /** Dia ao qual o brinde pertence e cuja rodada será organizada. */
  drawDate?: string;
  /** Vagas encerradas sem ganhador ao concluir o grupo, para preservar o histórico ao reabrir. */
  closedSlots?: number;
}

export interface EventRaffleDraw {
  id: string;
  prizeId: string;
  prizeName: string;
  order: number;
  entryPin: string;
  entryEmail: string;
  registrationId?: number;
  winnerName: string;
  drawnAt: number;
  drawDate?: string;
  status: 'pending' | 'confirmed' | 'annulled';
  isPresent?: boolean;
  resolvedAt?: number;
  annulmentReason?: string;
}

export interface EventRaffle {
  status: 'draft' | 'active' | 'completed';
  prizes: EventRafflePrize[];
  draws: EventRaffleDraw[];
  /** Estado independente de cada grupo de brindes por data. */
  groupStates?: Record<string, { status: 'draft' | 'active' | 'completed'; startedAt?: number; completedAt?: number; reopenedAt?: number }>;
  startedAt?: number;
  completedAt?: number;
}

export interface EventRaffleSettings {
  scope: 'day' | 'event';
  requirePresence: boolean;
  winnerLimit?: 'day' | 'event';
}

export interface TournamentEvent {
  pin: string;
  name: string;
  bannerUrl?: string;
  active: boolean;
  createdAt: number;
  config?: TournamentConfig;
  pairs?: TournamentPair[];
  matches?: TournamentMatch[];
  entries?: TournamentEntry[];
  /** Registros de substituições que preservam o histórico de participação por categoria. */
  categoryReplacements?: CategoryReplacementRecord[];
  sponsors?: EventSponsor[];
  raffleSettings?: EventRaffleSettings;
  raffle?: EventRaffle;
  coAdminPins?: string[];
  /** PINs com acesso operacional restrito no evento. */
  helperPins?: string[];
  judgePins?: string[];
  eventDateText?: string;
  /** Período de inscrição */
  startDate?: string;
  endDate?: string;
  /** Período do torneio */
  tournamentStartDate?: string;
  tournamentEndDate?: string;
  location?: string;
  /** Link para abrir no Google Maps */
  locationMapUrl?: string;
  courtsCount?: number;
  courtNames?: string[];
  /** Quantidade de partidas exibidas na fila por quadra disponível (padrão 4). */
  queueMatchesPerCourt?: number;
  interdictedCourts?: string[];
  registrationFee?: number;
  extraCategoryFee?: number;
  /** Percentual devolvido quando o cancelamento é solicitado no período de inscrição. */
  registrationCancellationRefundPercent?: 100 | 50;
  /** Percentual devolvido quando o cancelamento é solicitado fora do período de inscrição. */
  outsideRegistrationCancellationRefundPercent?: 100 | 75 | 50;
  /** Limite de jogadores com pagamento confirmado por categoria (padrão 8) */
  paymentType?: EventPaymentTypeOption;
  /** Chave Pix do recebedor para pagamento manual via Pix Estático. */
  pixKey?: string;
  /** Nome do recebedor para o BR Code Pix (máx 25 chars, sem acentos). */
  pixReceiverName?: string;
  /** Cidade do recebedor para o BR Code Pix (máx 15 chars, sem acentos). */
  pixCity?: string;
  /**
   * Exige que o atleta anexe o comprovante de pagamento para finalizar a inscrição.
   * Aplica-se apenas ao tipo de pagamento manual. Padrão: `true`.
   */
  requiresReceipt?: boolean;
  organizerEmail?: string;
  marketplaceFeePercent?: number;
  eventStatus?: EventStatusOption;
  eventType?: EventTypeOption;
  /** Define se a classificação soma resultados por inscrição individual ou por time. */
  scoreTarget?: 'Inscrito' | 'Time';
  registrationType?: EventRegistrationTypeOption;
  sportGroup?: string;
  sportId?: string;
  sportName?: string;
  sportRules?: EventSportRules;
  setsCount?: 1 | 3 | 5;
  gamesPerSet?: number;
  teamDrawType?: TeamDrawTypeOption;
  bracketDrawType?: DrawTypeOption;
  matchDrawType?: DrawTypeOption;
  showRegisteredParticipants?: boolean;
  /** Onde participantes podem formar duplas. Ausente em eventos antigos: usa allowUserTeamFormation legado. */
  teamFormationMode?: 'none' | 'registration' | 'event' | 'registration_and_event';
  allowUserTeamFormation?: boolean;
  allowUserScoreEntry?: boolean;
  /** Permite que qualquer usuário inscrito inscreva parceiros não cadastrados (inscrição simplificada) */
  allowUserPartnerRegistration?: boolean;
  rankingMatchesPerTeam?: number;
  /** Critério para desempate técnico quando todos os números forem matematicamente iguais: Rank Compartilhado, Alfabético ou Sorteio */
  technicalTieBreak?: TechnicalTieBreakOption;
  /** Mapeamento de categoryId -> array de pins/emails dos ganhadores de sorteio manual */
  technicalTieDrawWinners?: Record<string, string[]>;
  /** Parâmetros usados pelos motores preditivos do Super 8. Eventos antigos usam os padrões atuais do motor. */
  super8PredictorSettings?: Super8PredictorSettings | Super8PredictorSettingsByFormat;
  /** Número de grupos por chave no Super 8 duplas (padrão 2, ex: A1, A2 por chave) */
  groupsPerBracket?: number;
  categories?: EventCategory[];
  /** Grupos de inscrição configurados pelo administrador do evento. */
  categoryGroups?: string[];
  regulationUrl?: string;
  regulationFileName?: string;
  information?: string;
  /** Reinicia a amostra usada para calcular a duração média da quadra na fila. */
  queueDurationHistoryResetAt?: string;
}

export interface CategoryReplacementRecord {
  id: string;
  categoryId: string;
  categoryName: string;
  outgoing: Pick<TournamentEntry, 'registrationId' | 'email' | 'pin' | 'name' | 'nickname'>;
  incoming: Pick<TournamentEntry, 'registrationId' | 'email' | 'pin' | 'name' | 'nickname'>;
  teamCode?: string;
  affectedMatchIds: string[];
  createdAt: number;
  actorEmail: string;
}

export type TeamFormationMode = NonNullable<TournamentEvent['teamFormationMode']>;

/** Mantém eventos antigos funcionando até que o administrador escolha um modo novo. */
export const resolveTeamFormationMode = (
  event: Pick<TournamentEvent, 'teamFormationMode' | 'allowUserTeamFormation'>,
): TeamFormationMode => event.teamFormationMode ?? (event.allowUserTeamFormation ? 'registration_and_event' : 'none');

export interface PaymentItem {
  id: string;
  date: number;
  amount: number;
  refundAmount?: number;
  receiptUrl?: string;
  receiptFileName?: string;
  provider?: 'manual' | 'mercadopago';
  providerPaymentId?: string;
  status?: 'approved' | 'pending' | 'rejected' | 'cancelled' | 'refunded' | string;
}

export interface MercadoPagoCheckoutInfo {
  provider: 'mercadopago';
  preferenceId: string;
  initPoint: string;
  sandboxInitPoint?: string;
  externalReference: string;
  amount: number;
  paymentMethod?: 'pix' | string;
  status: 'created' | 'pending' | 'approved' | 'rejected' | 'cancelled' | 'refunded';
  expiresAt?: string;
  createdAt: number;
  updatedAt?: number;
  lastPaymentId?: string;
}

export interface CategoryPartnerInfo {
  name: string;
  email: string;
  phone: string;
}

export interface TournamentEntry {
  registrationId?: number;
  email: string;
  name: string;
  nickname: string;
  pin: string;
  joinedAt: number;
  gender?: 'M' | 'F';
  checkedIn?: boolean;
  checkInDate?: string;
  checkInDates?: string[];
  dueAmount?: number;
  paymentStatus?: PaymentStatus;
  paidAmount?: number;
  refundAmount?: number;
  refundRate?: number;
  refundRequestedAt?: number;
  payments?: PaymentItem[];
  mercadoPagoCheckout?: MercadoPagoCheckoutInfo;
  categoryIds?: string[];
  phone: string;
  shirtSize: 'P' | 'M' | 'G';
  partnerName?: string;
  partnerEmail?: string;
  partnerPhone?: string;
  categoryPartners?: Record<string, CategoryPartnerInfo>;
  disabled?: boolean;
  disabledReason?: string;
  regulationAccepted?: boolean;
  regulationAcceptedAt?: number;
  isSimplified?: boolean;
}

/**
 * Formata o Inscrição_ID para 4 dígitos (ex: 1 -> "0001", 24 -> "0024").
 */
export const formatRegistrationId = (id?: number | string | null): string => {
  if (id === undefined || id === null || id === '') return '';
  const num = Number(id);
  if (isNaN(num) || num <= 0) return String(id);
  return String(num).padStart(4, '0');
};

/**
 * Gera o próximo número sequencial de inscrição único para o evento.
 */
export const getNextRegistrationId = (
  entries?: Array<{ registrationId?: number | string | null }> | null,
): number => {
  if (!entries || entries.length === 0) return 1;
  const ids = entries
    .map((e) => Number(e.registrationId))
    .filter((n) => !isNaN(n) && n > 0);
  if (ids.length === 0) return 1;
  return Math.max(...ids) + 1;
};

/**
 * Indica se uma inscrição está ativa (não desativada e não cancelada).
 */
export const isActiveTournamentEntry = (entry?: Partial<TournamentEntry> | null): boolean =>
  Boolean(entry && !entry.disabled && entry.paymentStatus !== 'Cancelado');

/**
 * Remove duplicatas de inscrições do evento (em memória), garantindo
 * unicidade por e-mail ou PIN fixo/real.
 * Nota: NUNCA usar registrationId para deduplicar, pois se dois atletas
 * diferentes sofrerem colisão de ID numérico sequencial, um atleta não deve engolir o outro.
 */
export const deduplicateTournamentEntries = (entries: TournamentEntry[]): TournamentEntry[] => {
  if (!entries || entries.length <= 1) return entries || [];
  const result: TournamentEntry[] = [];
  const seenEmails = new Set<string>();
  const seenPins = new Set<string>();

  for (const entry of entries) {
    const emailKey = entry.email?.trim() ? entry.email.toLowerCase().trim() : null;
    const pin = entry.pin?.toUpperCase().trim();
    const pinKey = pin && !pin.startsWith('TEMP') && !pin.startsWith('SIMP') ? pin : null;

    const isDuplicate = Boolean(
      (emailKey && seenEmails.has(emailKey)) ||
      (pinKey && seenPins.has(pinKey))
    );

    if (isDuplicate) {
      const existingIdx = result.findIndex(
        (e) =>
          (emailKey && e.email && e.email.toLowerCase().trim() === emailKey) ||
          (pinKey && e.pin && e.pin.toUpperCase().trim() === pinKey)
      );
      if (existingIdx >= 0) {
        result[existingIdx] = {
          ...result[existingIdx],
          ...entry,
          registrationId: entry.registrationId || result[existingIdx].registrationId,
          categoryIds: (entry.categoryIds && entry.categoryIds.length > 0) ? entry.categoryIds : result[existingIdx].categoryIds,
        };
      }
    } else {
      if (emailKey) seenEmails.add(emailKey);
      if (pinKey) seenPins.add(pinKey);
      result.push(entry);
    }
  }

  return result;
};

export interface EventRegistration {
  pin: string;
  name: string;
  joinedAt: number;
  bannerUrl?: string | null;
  paymentStatus?: PaymentStatus;
}
