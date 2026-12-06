import type { TournamentEvent, TournamentEntry, PaymentItem, PaymentStatus } from '../types';
import {
  calculateRegistrationPrice,
  reconcileLegacyPendingPaymentAmounts,
} from '../domain/registration/engine/pricingEngine';

export interface EventPaymentStats {
  totalDue: number;
  totalPaid: number;
  totalAwaiting: number;
  totalPre: number;
  totalRefused: number;
  totalToRefund: number;
  totalRefunded: number;

  paidCount: number;
  exemptCount: number;
  awaitingReceiptsCount: number;
  awaitingCount: number;
  preCount: number;
  refusedReceiptsCount: number;
  refusedCount: number;
  toRefundReceiptsCount: number;
  toRefundCount: number;
  refundedReceiptsCount: number;
  refundedCount: number;

  totalReceiptsCount: number;
  actionablePendingCount: number;
}

export type PaymentReviewStatus =
  | 'Confirmado'
  | 'Aguardando Confirmação'
  | 'Recusado'
  | 'A devolver'
  | 'Devolvido'
  | 'Isento';

export const getPaymentReviewStatus = (payment: PaymentItem): PaymentReviewStatus => {
  if (payment.status === 'Confirmado' || payment.status === 'approved' || payment.status === 'Pago') {
    return 'Confirmado';
  }
  if (payment.status === 'Recusado' || payment.status === 'rejected') {
    return 'Recusado';
  }
  if (payment.status === 'A devolver') {
    return 'A devolver';
  }
  if (payment.status === 'Devolvido' || payment.status === 'refunded' || payment.status === 'cancelled' || payment.status === 'Cancelado') {
    return 'Devolvido';
  }
  if (payment.status === 'Isento') {
    return 'Isento';
  }
  return 'Aguardando Confirmação';
};

export const getEffectivePaymentItemStatus = (
  payment: PaymentItem,
  entryPaymentStatus?: PaymentStatus
): PaymentReviewStatus => {
  if (payment.status) {
    return getPaymentReviewStatus(payment);
  }
  if (entryPaymentStatus === 'Confirmado' || entryPaymentStatus === 'Pago') {
    return 'Confirmado';
  }
  if (entryPaymentStatus === 'Isento') {
    return 'Isento';
  }
  if (entryPaymentStatus === 'Recusado') {
    return 'Recusado';
  }
  if (entryPaymentStatus === 'A devolver') {
    return 'A devolver';
  }
  if (entryPaymentStatus === 'Devolvido') {
    return 'Devolvido';
  }
  return 'Aguardando Confirmação';
};

export interface ResolveEntryPaymentOptions {
  event?: Pick<TournamentEvent, 'registrationFee' | 'extraCategoryFee'>;
  dueAmount?: number;
  paymentsOverride?: PaymentItem[];
}

export interface ResolvedEntryPaymentState {
  /** Soma apenas dos pagamentos efetivamente recebidos ('Confirmado' / 'approved' / 'Pago'). */
  confirmedPaidAmount: number;
  /** Soma dos pagamentos quitados incluindo isenções ('Confirmado' / 'approved' / 'Pago' / 'Isento'). */
  settledAmount: number;
  /** Soma de valores já submetidos (confirmados + isentos + aguardando confirmação). */
  submittedAmount: number;
  /** Valor devido considerado para a inscrição. */
  dueAmount: number;
  /** Saldo pendente após descontar valores quitados (Confirmado + Isento). */
  pendingAmount: number;
  /** Status agregado derivado dos itens de pagamento e da configuração do evento. */
  paymentStatus: NonNullable<TournamentEntry['paymentStatus']>;
  isCancelled: boolean;
  isFreeEvent: boolean;
  isExempt: boolean;
  isConfirmed: boolean;
  hasAwaitingReview: boolean;
}

/**
 * Deriva de forma determinística o status financeiro e os totais de uma inscrição
 * a partir de seus itens de pagamento (`payments`), eliminando divergências entre
 * o campo raiz `entry.paymentStatus` e os status individuais dos comprovantes.
 */
export const resolveEntryPaymentState = (
  entry: Pick<TournamentEntry, 'paymentStatus' | 'paidAmount' | 'dueAmount' | 'payments' | 'disabled' | 'categoryIds'> & {
    receiptUrl?: string;
    receiptFileName?: string;
    joinedAt?: number;
    pin?: string;
  },
  options?: ResolveEntryPaymentOptions
): ResolvedEntryPaymentState => {
  const isCancelled = Boolean(entry.disabled || entry.paymentStatus === 'Cancelado');
  const isFreeEvent = Boolean(
    options?.event &&
    (options.event.registrationFee ?? 0) === 0 &&
    (options.event.extraCategoryFee ?? 0) === 0
  );

  const rawDue =
    options?.dueAmount !== undefined
      ? options.dueAmount
      : options?.event
      ? isFreeEvent
        ? 0
        : entry.dueAmount ?? calculateRegistrationPrice(entry.categoryIds || [], options.event).dueAmount
      : entry.dueAmount ?? 0;
  const dueAmount = Math.max(0, Number(rawDue) || 0);

  const rawPayments: PaymentItem[] = options?.paymentsOverride
    ? options.paymentsOverride
    : Array.isArray(entry.payments) && entry.payments.length > 0
    ? entry.payments
    : entry.receiptUrl
    ? [
        {
          id: `legacy-${entry.pin || 'receipt'}`,
          amount: entry.paidAmount || dueAmount,
          date: entry.joinedAt || 0,
          receiptUrl: entry.receiptUrl,
          receiptFileName: entry.receiptFileName || 'Comprovante',
          provider: 'manual',
          status: entry.paymentStatus || 'pending',
        },
      ]
    : [];

  const payments = reconcileLegacyPendingPaymentAmounts(rawPayments, dueAmount);

  if (payments.length > 0) {
    let confirmedPaidAmount = 0;
    let exemptAmount = 0;
    let awaitingAmount = 0;
    let hasAwaitingReview = false;
    let hasExemptItem = false;
    let hasToRefund = false;
    let hasRefunded = false;
    let hasRefused = false;

    for (const payment of payments) {
      const status = getEffectivePaymentItemStatus(payment, entry.paymentStatus);
      const amount = Number(payment.amount || 0);
      if (status === 'Confirmado') {
        confirmedPaidAmount += amount;
      } else if (status === 'Isento') {
        exemptAmount += amount;
        hasExemptItem = true;
      } else if (status === 'Aguardando Confirmação') {
        awaitingAmount += amount;
        hasAwaitingReview = true;
      } else if (status === 'A devolver') {
        hasToRefund = true;
      } else if (status === 'Devolvido') {
        hasRefunded = true;
      } else if (status === 'Recusado') {
        hasRefused = true;
      }
    }

    const settledAmount = Number((confirmedPaidAmount + exemptAmount).toFixed(2));
    const submittedAmount = Number((settledAmount + awaitingAmount).toFixed(2));
    const dueCents = Math.round(dueAmount * 100);
    const confirmedCents = Math.round(confirmedPaidAmount * 100);

    let paymentStatus: NonNullable<TournamentEntry['paymentStatus']>;
    if (isCancelled) {
      paymentStatus = entry.paymentStatus === 'Cancelado' ? 'Cancelado' : (entry.paymentStatus || 'Cancelado');
    } else if (isFreeEvent) {
      paymentStatus = 'Confirmado';
    } else if (hasAwaitingReview) {
      paymentStatus = 'Aguardando Confirmação';
    } else if (hasExemptItem) {
      paymentStatus = 'Isento';
    } else if (dueCents <= 0 || confirmedCents >= dueCents) {
      paymentStatus = 'Confirmado';
    } else if (confirmedCents > 0) {
      paymentStatus = 'Pendente';
    } else if (hasToRefund) {
      paymentStatus = 'A devolver';
    } else if (hasRefunded) {
      paymentStatus = 'Devolvido';
    } else if (hasRefused) {
      paymentStatus = 'Recusado';
    } else {
      paymentStatus = 'Pendente';
    }

    const isExempt = !isCancelled && paymentStatus === 'Isento';
    const isConfirmed =
      !isCancelled &&
      (isFreeEvent || paymentStatus === 'Confirmado' || paymentStatus === 'Pago' || paymentStatus === 'Isento');
    const pendingAmount =
      isCancelled || isExempt
        ? 0
        : Math.max(0, Number((dueAmount - settledAmount).toFixed(2)));

    return {
      confirmedPaidAmount: Number(confirmedPaidAmount.toFixed(2)),
      settledAmount,
      submittedAmount,
      dueAmount,
      pendingAmount,
      paymentStatus,
      isCancelled,
      isFreeEvent,
      isExempt,
      isConfirmed,
      hasAwaitingReview: !isCancelled && hasAwaitingReview,
    };
  }

  const paymentStatus: NonNullable<TournamentEntry['paymentStatus']> = isCancelled
    ? entry.paymentStatus === 'Cancelado'
      ? 'Cancelado'
      : entry.paymentStatus || 'Cancelado'
    : isFreeEvent
    ? 'Confirmado'
    : entry.paymentStatus || 'Pendente';

  const isConfirmedPaidStatus = paymentStatus === 'Confirmado' || paymentStatus === 'Pago';
  const confirmedPaidAmount = isConfirmedPaidStatus ? Number(entry.paidAmount ?? dueAmount) : Number(entry.paidAmount ?? 0);
  const isExempt = !isCancelled && paymentStatus === 'Isento';
  const settledAmount = isExempt ? Math.max(dueAmount, confirmedPaidAmount) : confirmedPaidAmount;
  const hasAwaitingReview = !isCancelled && paymentStatus === 'Aguardando Confirmação';
  const submittedAmount = hasAwaitingReview ? Math.max(dueAmount, settledAmount) : settledAmount;
  const isConfirmed = !isCancelled && (isFreeEvent || isConfirmedPaidStatus || isExempt);
  const pendingAmount =
    isCancelled || isExempt
      ? 0
      : Math.max(0, Number((dueAmount - settledAmount).toFixed(2)));

  return {
    confirmedPaidAmount: Number(confirmedPaidAmount.toFixed(2)),
    settledAmount: Number(settledAmount.toFixed(2)),
    submittedAmount: Number(submittedAmount.toFixed(2)),
    dueAmount,
    pendingAmount,
    paymentStatus,
    isCancelled,
    isFreeEvent,
    isExempt,
    isConfirmed,
    hasAwaitingReview,
  };
};

export const getEventPaymentStats = (event: TournamentEvent): EventPaymentStats => {
  const entries = event.entries || [];
  const defaultFee = event.registrationFee || 0;

  let totalDue = 0;
  let totalPaid = 0;
  let totalAwaiting = 0;
  let totalPre = 0;
  let totalRefused = 0;
  let totalToRefund = 0;
  let totalRefunded = 0;

  const paidPins = new Set<string>();
  const exemptPins = new Set<string>();
  const awaitingPins = new Set<string>();
  const prePins = new Set<string>();
  const refusedPins = new Set<string>();
  const toRefundPins = new Set<string>();
  const refundedPins = new Set<string>();

  let awaitingReceiptsCount = 0;
  let refusedReceiptsCount = 0;
  let toRefundReceiptsCount = 0;
  let refundedReceiptsCount = 0;
  let totalReceiptsCount = 0;

  entries.forEach((entry) => {
    const resolvedEntry = resolveEntryPaymentState(entry, { event });
    const isCancelled = resolvedEntry.isCancelled;
    const isExempt = resolvedEntry.isExempt;
    // Recalcula o valor devido com base nas categorias para corrigir entry.dueAmount desatualizado
    const calculatedDue = calculateRegistrationPrice(entry.categoryIds || [], event).dueAmount;
    const storedDue = entry.dueAmount ?? defaultFee;
    const entryDue = isExempt ? 0 : Math.max(storedDue, calculatedDue);

    // Soma ao total devido apenas inscrições ativas (não canceladas) e não isentas
    if (!isCancelled && !isExempt) {
      totalDue += entryDue;
    }

    if (isExempt && !isCancelled) {
      exemptPins.add(entry.pin);
    }

    const payments = entry.payments || [];
    let entryPaid = 0;

    if (payments.length > 0) {
      payments.forEach((p) => {
        if (p.receiptUrl) {
          totalReceiptsCount++;
        }
        const revStatus = getPaymentReviewStatus(p);
        const amt = revStatus === 'A devolver' || revStatus === 'Devolvido'
          ? p.refundAmount ?? p.amount ?? 0
          : p.amount || 0;

        if (revStatus === 'Confirmado') {
          entryPaid += amt;
          totalPaid += amt;
          paidPins.add(entry.pin);
        } else if (revStatus === 'Aguardando Confirmação') {
          totalAwaiting += amt;
          awaitingReceiptsCount++;
          awaitingPins.add(entry.pin);
        } else if (revStatus === 'Recusado') {
          totalRefused += amt;
          refusedReceiptsCount++;
          refusedPins.add(entry.pin);
        } else if (revStatus === 'A devolver') {
          totalToRefund += amt;
          toRefundReceiptsCount++;
          toRefundPins.add(entry.pin);
        } else if (revStatus === 'Devolvido') {
          totalRefunded += amt;
          refundedReceiptsCount++;
          refundedPins.add(entry.pin);
        }
      });
    } else {
      // Legacy sem payments array
      if (!isCancelled && (entry.paymentStatus === 'Confirmado' || entry.paymentStatus === 'Pago')) {
        const legacyPaid = entry.paidAmount ?? entryDue;
        entryPaid = legacyPaid;
        totalPaid += legacyPaid;
        paidPins.add(entry.pin);
      } else if (entry.paymentStatus === 'Recusado') {
        refusedPins.add(entry.pin);
        totalRefused += entryDue;
      } else if (entry.paymentStatus === 'A devolver') {
        toRefundPins.add(entry.pin);
        totalToRefund += entry.paidAmount ?? entryDue;
      } else if (entry.paymentStatus === 'Devolvido') {
        refundedPins.add(entry.pin);
        totalRefunded += entry.paidAmount ?? entryDue;
      }
    }

    // Pré-inscrito / Saldo ou diferença a pagar: Ativo, não isento e com saldo em aberto sem comprovante em análise
    const pendingReviewSum = payments.reduce(
      (sum, p) => (getPaymentReviewStatus(p) === 'Aguardando Confirmação' ? sum + (p.amount || 0) : sum),
      0
    );
    const uncoveredDue = Math.max(0, entryDue - entryPaid - pendingReviewSum);

    if (!isCancelled && !isExempt && uncoveredDue > 0) {
      prePins.add(entry.pin);
      totalPre += uncoveredDue;
    }
  });

  return {
    totalDue,
    totalPaid,
    totalAwaiting,
    totalPre,
    totalRefused,
    totalToRefund,
    totalRefunded,

    paidCount: paidPins.size,
    exemptCount: exemptPins.size,
    awaitingReceiptsCount,
    awaitingCount: awaitingPins.size,
    preCount: prePins.size,
    refusedReceiptsCount,
    refusedCount: refusedPins.size,
    toRefundReceiptsCount,
    toRefundCount: toRefundPins.size,
    refundedReceiptsCount,
    refundedCount: refundedPins.size,

    totalReceiptsCount,
    actionablePendingCount: awaitingReceiptsCount + toRefundReceiptsCount,
  };
};
