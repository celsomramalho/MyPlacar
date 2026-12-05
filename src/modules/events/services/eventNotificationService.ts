import { addDoc, collection, getDocs, query, where, type Firestore } from 'firebase/firestore';
import { formatRegistrationId, type EventCategory, type PaymentItem, type TournamentEntry, type TournamentEvent } from '../types';

export const buildCategoryReplacementNoticeContent = (
  event: TournamentEvent,
  category: EventCategory,
  outgoing: TournamentEntry,
  outgoingUpdated: TournamentEntry,
  incomingUpdated: TournamentEntry,
  hadExistingIncoming: boolean,
): string => {
  const formatAthleteLabel = (entry: TournamentEntry) => {
    const displayName = entry.name || entry.nickname || entry.email;
    return entry.pin ? `${displayName} (PIN ${entry.pin})` : displayName;
  };
  const sumPaid = (entry: TournamentEntry) => {
    const paymentsSum = (entry.payments || []).reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
    return paymentsSum > 0 ? paymentsSum : Number(entry.paidAmount) || 0;
  };

  const categoryLabel = category.abbreviation ? `${category.name} (${category.abbreviation})` : category.name;
  const outgoingName = outgoing.name || outgoing.nickname || outgoing.email;
  const incomingName = incomingUpdated.name || incomingUpdated.nickname || incomingUpdated.email;
  const outgoingPaid = sumPaid(outgoingUpdated);
  const incomingPaid = sumPaid(incomingUpdated);
  const incomingDue = incomingUpdated.dueAmount ?? 0;

  const isOutgoingCancelled = outgoingUpdated.paymentStatus === 'Cancelado' || outgoingUpdated.disabled === true;
  const outgoingPaymentText = isOutgoingCancelled
    ? `inscrição marcada como Cancelada${outgoingPaid > 0 ? ` (pagamento registrado de R$ ${outgoingPaid.toFixed(2)} mantido no histórico, sem transferência)` : ' (sem transferência automática de pagamentos)'}.`
    : `mantido(a) nas demais categorias com valor devido recalculado para R$ ${(outgoingUpdated.dueAmount ?? 0).toFixed(2)} e status ${outgoingUpdated.paymentStatus || 'Pendente'} (pagamentos mantidos na inscrição, sem transferência).`;

  const incomingPaymentText = hadExistingIncoming
    ? `categoria adicionada à inscrição existente; valor devido atualizado para R$ ${incomingDue.toFixed(2)} e status ${incomingUpdated.paymentStatus || 'Pendente'}${incomingPaid > 0 ? ` (já pago: R$ ${incomingPaid.toFixed(2)})` : ''}.`
    : `nova inscrição com valor devido de R$ ${incomingDue.toFixed(2)}${incomingDue === 0 ? ' (categoria gratuita)' : ''} e status ${incomingUpdated.paymentStatus || 'Pendente'}, sem aproveitamento automático de pagamentos de quem saiu.`;

  return [
    `Substituição na categoria ${categoryLabel}${event.name ? ` — ${event.name}` : ''}:`,
    `• Saiu: ${formatAthleteLabel(outgoing)}`,
    `• Entrou: ${formatAthleteLabel(incomingUpdated)}`,
    `• Pagamento (${outgoingName}): ${outgoingPaymentText}`,
    `• Pagamento (${incomingName}): ${incomingPaymentText}`,
  ].join('\n');
};

export const eventNotificationService = {
  /** Cria avisos direcionados ao administrador principal e aos co-administradores do evento em um único registro. */
  notifyEventAdmins: async (
    db: Firestore,
    event: TournamentEvent,
    title: string,
    content: string,
    notificationType: string,
    metadata: Record<string, unknown> = {},
  ) => {
    try {
      const { extraTargetPins, extraTargetEmails, ...restMetadata } = metadata;
      // Evita duplicação se o aviso recente já existe para o mesmo evento e item (replacementId, paymentId ou registrationId)
      if (event.pin && notificationType) {
        const idKey = restMetadata.replacementId
          ? 'replacementId'
          : restMetadata.paymentId
            ? 'paymentId'
            : restMetadata.registrationId
              ? 'registrationId'
              : null;
        if (idKey && restMetadata[idKey]) {
          const dupQuery = query(
            collection(db, 'communications'),
            where('eventPin', '==', event.pin),
            where('notificationType', '==', notificationType),
            where(idKey, '==', restMetadata[idKey]),
          );
          const dupSnap = await getDocs(dupQuery);
          if (!dupSnap.empty) {
            return;
          }
        }
      }

      const coAdminPins = Array.from(new Set((event.coAdminPins || [])
        .map((pin) => pin.trim().toUpperCase())
        .filter(Boolean)));
      const usersSnapshot = coAdminPins.length
        ? await getDocs(collection(db, 'users'))
        : null;
      const coAdmins = (usersSnapshot?.docs || [])
        .map((snapshot) => ({ id: snapshot.id, ...(snapshot.data() as Record<string, unknown>) }))
        .filter((user) => coAdminPins.includes(String(user['pin'] || '').trim().toUpperCase()));

      const extraPins = Array.isArray(extraTargetPins)
        ? extraTargetPins.map((pin) => String(pin || '').trim().toUpperCase()).filter(Boolean)
        : [];
      const extraEmails = Array.isArray(extraTargetEmails)
        ? extraTargetEmails.map((email) => String(email || '').trim().toLowerCase()).filter(Boolean)
        : [];

      const targetUserPins = Array.from(new Set([...coAdminPins, ...extraPins]));
      const targetUserEmails = Array.from(new Set([
        event.organizerEmail ? event.organizerEmail.trim().toLowerCase() : '',
        ...coAdmins.map((user) => String(user['email'] || '').trim().toLowerCase()),
        ...extraEmails,
      ].filter(Boolean)));

      await addDoc(collection(db, 'communications'), {
        type: 'message',
        title,
        content,
        authorId: 'system',
        authorName: event.name || 'Organização',
        createdAt: Date.now(),
        targetUserId: 'admin',
        targetUserEmail: 'celsomramalho@gmail.com',
        targetUserPin: '',
        targetUserPins,
        targetUserEmails,
        isPinned: false,
        readBy: [],
        eventPin: event.pin,
        notificationType,
        ...restMetadata,
      });
    } catch (err) {
      console.warn(`Erro ao criar aviso ${notificationType} para administradores do evento:`, err);
    }
  },
  /**
   * a & e) Envia aviso para o usuário toda vez que ele fizer uma inscrição e ela for confirmada:
   * "Inscrição confirmada no evento [nome do evento], categoria(s): [categorias], [local] e [data]" (uma única vez).
   */
  notifyRegistrationConfirmed: async (
    db: Firestore,
    event: TournamentEvent,
    entry: TournamentEntry,
  ) => {
    try {
      const userPin = (entry.pin || '').trim();
      const userEmail = (entry.email || '').trim().toLowerCase();
      const catNames = (entry.categoryIds || [])
        .map((id) => {
          const cat = (event.categories || []).find((c) => c.id === id);
          return cat ? `${cat.name} (${cat.abbreviation})` : null;
        })
        .filter(Boolean)
        .join(', ');
      const catStr = catNames ? `, categoria(s): ${catNames}` : '';

      await eventNotificationService.notifyEventAdmins(
        db,
        event,
        'Nova Inscrição no Evento',
        `${entry.name || entry.nickname || userEmail || userPin || 'Novo participante'} realizou inscrição no evento ${event.name}${catStr}.`,
        'event_registration_created',
        { registrationId: entry.registrationId || null },
      );
      if (event.registrationType === 'Simplificada' || (!userPin && !userEmail)) return;

      const locationStr = event.location ? `${event.location}` : 'Local a definir';
      const dateStr = event.eventDateText
        ? event.eventDateText
        : event.startDate
          ? new Date(event.startDate).toLocaleDateString('pt-BR')
          : 'Data a confirmar';

      const isConfirmed = entry.paymentStatus === 'Confirmado' || entry.paymentStatus === 'Pago' || entry.paymentStatus === 'Isento';
      const title = isConfirmed ? 'Inscrição Confirmada' : 'Inscrição Recebida';
      const content = isConfirmed
        ? `Inscrição confirmada no evento ${event.name}${catStr}, ${locationStr} e ${dateStr}.`
        : `Sua inscrição no evento ${event.name}${catStr} foi recebida. ${locationStr}, ${dateStr}. Aguardando confirmação de pagamento.`;

      await addDoc(collection(db, 'communications'), {
        type: 'message',
        title,
        content,
        authorId: 'system',
        authorName: event.name || 'Organização',
        createdAt: Date.now(),
        targetUserId: userPin || userEmail,
        targetUserPin: userPin,
        targetUserEmail: userEmail,
        isPinned: true,
        readBy: [],
        eventPin: event.pin,
        notificationType: 'registration_confirmed',
      });
    } catch (err) {
      console.warn('Erro ao criar aviso de inscrição:', err);
    }
  },

  /**
   * Envia aviso de pré-inscrição realizada para o atleta com os dados de pagamento Pix
   * e instruções para anexar comprovante em Gerenciar Inscrição.
   */
  notifyPreRegistration: async (
    db: Firestore,
    event: TournamentEvent,
    entry: TournamentEntry,
    dueAmount: number,
    pixCode?: string,
  ) => {
    try {
      const userPin = (entry.pin || '').trim();
      const userEmail = (entry.email || '').trim().toLowerCase();
      if (!userPin && !userEmail) return;

      const catNames = (entry.categoryIds || [])
        .map((id) => {
          const cat = (event.categories || []).find((c) => c.id === id);
          return cat ? `${cat.name} (${cat.abbreviation})` : null;
        })
        .filter(Boolean)
        .join(', ');
      const catStr = catNames ? ` na(s) categoria(s) ${catNames}` : '';
      const regIdFormatted = formatRegistrationId(entry.registrationId);
      const regIdStr = regIdFormatted ? ` (Inscrição #${regIdFormatted})` : '';

      // Evita duplicar comunicação de pré-inscrição recente para o mesmo evento e usuário
      if (userEmail) {
        const existingQuery = query(
          collection(db, 'communications'),
          where('eventPin', '==', event.pin),
          where('notificationType', '==', 'pre_registration'),
          where('targetUserEmail', '==', userEmail),
        );
        const existingSnap = await getDocs(existingQuery);
        if (!existingSnap.empty) {
          return;
        }
      }

      const content = `Sua pré-inscrição no evento ${event.name}${regIdStr}${catStr} foi realizada com sucesso!\n\nPara garantir sua vaga, efetue o pagamento de R$ ${dueAmount.toFixed(2)} via Pix e anexe o comprovante em "Gerenciar inscrição" do torneio.`;

      await addDoc(collection(db, 'communications'), {
        type: 'message',
        title: 'Pré-inscrição Realizada',
        content,
        authorId: 'system',
        authorName: event.name || 'Organização',
        createdAt: Date.now(),
        targetUserId: userPin || userEmail,
        targetUserPin: userPin,
        targetUserEmail: userEmail,
        isPinned: false,
        readBy: [],
        eventPin: event.pin,
        notificationType: 'pre_registration',
        pixCode: pixCode || null,
        dueAmount: dueAmount || null,
      });
    } catch (err) {
      console.warn('Erro ao criar aviso de pré-inscrição:', err);
    }
  },

  /**
   * b) Envia aviso para o usuário toda vez que for criado um histórico de pagamento:
   * "Pagamento salvo e pendente de confirmação, [data], [valor], [comprovante]"
   */
  notifyPaymentCreated: async (
    db: Firestore,
    event: TournamentEvent,
    entry: TournamentEntry,
    payment: PaymentItem,
  ) => {
    try {
      await eventNotificationService.notifyEventAdmins(
        db,
        event,
        'Novo Pagamento no Evento',
        `${entry.name || entry.nickname || entry.email || 'Participante'} registrou um pagamento de R$ ${payment.amount.toFixed(2)} no evento ${event.name}.`,
        'event_payment_created',
        { paymentId: payment.id || null, registrationId: entry.registrationId || null },
      );
      if (event.registrationType === 'Simplificada') return;
      const userPin = (entry.pin || '').trim();
      const userEmail = (entry.email || '').trim().toLowerCase();
      if (!userPin && !userEmail) return;

      const dateFormatted = new Date(payment.date).toLocaleDateString('pt-BR');
      const amountFormatted = `R$ ${payment.amount.toFixed(2)}`;
      const receiptFormatted = payment.receiptUrl
        ? (payment.receiptFileName || 'Comprovante anexado')
        : 'Sem comprovante';

      const content = `Pagamento salvo e pendente de confirmação. Data: ${dateFormatted}, Valor: ${amountFormatted}, Comprovante: ${receiptFormatted}.`;

      await addDoc(collection(db, 'communications'), {
        type: 'message',
        title: 'Pagamento Salvo',
        content,
        authorId: 'system',
        authorName: event.name || 'Organização',
        createdAt: Date.now(),
        targetUserId: userPin || userEmail,
        targetUserPin: userPin,
        targetUserEmail: userEmail,
        isPinned: false,
        readBy: [],
        eventPin: event.pin,
        paymentId: payment.id,
        notificationType: 'payment_created',
      });
    } catch (err) {
      console.warn('Erro ao criar aviso de pagamento salvo:', err);
    }
  },

  /**
   * c) Envia aviso para o usuário toda vez que se inscreve em uma nova categoria:
   * "Você foi inscrito na categoria [Categoria (Sigla)] no evento [Nome do Evento]"
   */
  notifyNewCategory: async (
    db: Firestore,
    event: TournamentEvent,
    entry: TournamentEntry,
    category: EventCategory,
  ) => {
    try {
      if (event.registrationType === 'Simplificada') return;
      const userPin = (entry.pin || '').trim();
      const userEmail = (entry.email || '').trim().toLowerCase();
      if (!userPin && !userEmail) return;

      const content = `Você foi inscrito na categoria ${category.name} (${category.abbreviation}) no evento ${event.name}.`;

      await addDoc(collection(db, 'communications'), {
        type: 'message',
        title: 'Inscrição em Categoria',
        content,
        authorId: 'system',
        authorName: event.name || 'Organização',
        createdAt: Date.now(),
        targetUserId: userPin || userEmail,
        targetUserPin: userPin,
        targetUserEmail: userEmail,
        isPinned: false,
        readBy: [],
        eventPin: event.pin,
        categoryId: category.id,
        notificationType: 'new_category',
      });
    } catch (err) {
      console.warn('Erro ao criar aviso de nova categoria:', err);
    }
  },

  /**
   * Envia aviso para o usuário toda vez que inscrição for salva e tiver valor pendente maior que zero:
   * "Sua inscrição tem valores não pagos, sua inscrição só será válida após informar pagamento e este for confirmado"
   */
  notifyPendingPayment: async (
    db: Firestore,
    event: TournamentEvent,
    entry: TournamentEntry,
    pendingAmount: number,
  ) => {
    try {
      if (event.registrationType === 'Simplificada') return;
      const userPin = (entry.pin || '').trim();
      const userEmail = (entry.email || '').trim().toLowerCase();
      if (!userPin && !userEmail) return;
      if (pendingAmount <= 0) return;

      const content = `Sua inscrição tem valores não pagos (R$ ${pendingAmount.toFixed(2)} pendente). Sua inscrição só será válida após informar pagamento e este for confirmado.`;

      await addDoc(collection(db, 'communications'), {
        type: 'message',
        title: 'Valores Pendentes na Inscrição',
        content,
        authorId: 'system',
        authorName: event.name || 'Organização',
        createdAt: Date.now(),
        targetUserId: userPin || userEmail,
        targetUserPin: userPin,
        targetUserEmail: userEmail,
        isPinned: false,
        readBy: [],
        eventPin: event.pin,
        notificationType: 'pending_payment',
      });
    } catch (err) {
      console.warn('Erro ao criar aviso de pagamento pendente:', err);
    }
  },

  /**
   * Envia aviso para o usuário ao confirmar a saída ou exclusão de uma inscrição:
   * "Exclusão de inscrição confirmada: Sua inscrição no evento [Nome do Evento] foi cancelada/excluída com sucesso."
   */
  notifyRegistrationDeleted: async (
    db: Firestore,
    event: TournamentEvent,
    userPinOrEmail: string,
    _userNickname?: string,
  ) => {
    try {
      if (event.registrationType === 'Simplificada') return;
      const target = (userPinOrEmail || '').trim();
      if (!target) return;

      const content = `Sua inscrição no evento ${event.name || 'do torneio'} foi cancelada/excluída com sucesso.`;

      await addDoc(collection(db, 'communications'), {
        type: 'message',
        title: 'Exclusão de Inscrição Confirmada',
        content,
        authorId: 'system',
        authorName: event.name || 'Organização',
        createdAt: Date.now(),
        targetUserId: target,
        targetUserEmail: target.includes('@') ? target.toLowerCase() : '',
        targetUserPin: !target.includes('@') ? target : '',
        isPinned: false,
        readBy: [],
        eventPin: event.pin,
        notificationType: 'registration_deleted',
      });
    } catch (err) {
      console.warn('Erro ao criar aviso de exclusão de inscrição:', err);
    }
  },

  /**
   * Cria aviso completo de substituição de atleta na categoria para administradores
   * e atletas envolvidos, detalhando categoria, quem saiu, quem entrou e os pagamentos.
   */
  notifyCategoryReplacement: async (
    db: Firestore,
    event: TournamentEvent,
    category: EventCategory,
    outgoing: TournamentEntry,
    outgoingUpdated: TournamentEntry,
    incomingUpdated: TournamentEntry,
    replacementId: string,
    hadExistingIncoming: boolean,
  ): Promise<string> => {
    const content = buildCategoryReplacementNoticeContent(
      event,
      category,
      outgoing,
      outgoingUpdated,
      incomingUpdated,
      hadExistingIncoming,
    );
    const isRealPin = (pin?: string) => Boolean(pin && !pin.trim().toUpperCase().startsWith('TEMP'));
    const isRealEmail = (email?: string) => Boolean(email && !email.trim().toLowerCase().includes('@simplificada.local'));
    const includeAthletes = event.registrationType !== 'Simplificada';
    const extraTargetPins = includeAthletes
      ? [outgoingUpdated.pin, incomingUpdated.pin].filter(isRealPin)
      : [];
    const extraTargetEmails = includeAthletes
      ? [outgoingUpdated.email, incomingUpdated.email].filter(isRealEmail)
      : [];

    await eventNotificationService.notifyEventAdmins(
      db,
      event,
      'Substituição de Atleta na Categoria',
      content,
      'category_registration_replaced',
      {
        categoryId: category.id,
        replacementId,
        registrationId: incomingUpdated.registrationId || null,
        extraTargetPins,
        extraTargetEmails,
      },
    );
    return content;
  },
};
