import process from "node:process";
import admin from "firebase-admin";

// Inicializa o Firebase Admin se ainda não foi inicializado
if (!admin.apps.length) {
  try {
    const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!serviceAccountJson) {
      throw new Error("A variável de ambiente FIREBASE_SERVICE_ACCOUNT não está configurada.");
    }
    const serviceAccount = JSON.parse(serviceAccountJson);
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
    });
  } catch (error) {
    console.error("Erro ao inicializar Firebase Admin:", error);
  }
}

/**
 * Remove campos undefined/função recursivamente para garantir
 * que o objeto seja estritamente serializável pelo Firestore Admin SDK.
 */
function sanitize(value) {
  if (value === undefined || value === null) return value;
  if (Array.isArray(value)) {
    return value.map(sanitize).filter((v) => v !== undefined);
  }
  if (typeof value === "object") {
    const cleaned = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined && typeof v !== "function") {
        cleaned[k] = sanitize(v);
      }
    }
    return cleaned;
  }
  return value;
}

/**
 * API Route: POST /api/admin-save-event
 * Body: { event: TournamentEvent, adminPin: string }
 * Salva um evento no Firestore usando o Firebase Admin SDK (bypassa as regras de segurança).
 * Segurança: valida que adminPin pertence a um usuário isAdmin = true no Firestore.
 */
export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Método não permitido" });

  if (!admin.apps.length) {
    return res.status(500).json({ error: "Firebase Admin não inicializado" });
  }

  const { action, event, eventPin, adminEmail, adminPin: suppliedAdminPin, queue } = req.body || {};

  if (action === 'queue-update') {
    const allowedKeys = new Set(['matches', 'interdictedCourts', 'queueDurationHistoryResetAt', 'courtsCount', 'courtNames', 'queueMatchesPerCourt']);
    const queueKeys = queue && typeof queue === 'object' && !Array.isArray(queue) ? Object.keys(queue) : [];
    const hasMatches = Array.isArray(queue?.matches);
    const hasInterdictedCourts = Array.isArray(queue?.interdictedCourts)
      && queue.interdictedCourts.every((court) => typeof court === 'string');
    const hasQueueDurationHistoryResetAt = typeof queue?.queueDurationHistoryResetAt === 'string'
      && Number.isFinite(Date.parse(queue.queueDurationHistoryResetAt));
    const hasCourtsCount = typeof queue?.courtsCount === 'number'
      && Number.isInteger(queue.courtsCount)
      && queue.courtsCount >= 1;
    const hasCourtNames = Array.isArray(queue?.courtNames)
      && queue.courtNames.every((name) => typeof name === 'string');
    const hasQueueMatchesPerCourt = typeof queue?.queueMatchesPerCourt === 'number'
      && Number.isInteger(queue.queueMatchesPerCourt)
      && queue.queueMatchesPerCourt >= 1;
    if (!eventPin || !adminEmail || !suppliedAdminPin || queueKeys.length === 0
      || queueKeys.some((key) => !allowedKeys.has(key))
      || (queue?.matches !== undefined && !hasMatches)
      || (queue?.interdictedCourts !== undefined && !hasInterdictedCourts)
      || (queue?.queueDurationHistoryResetAt !== undefined && !hasQueueDurationHistoryResetAt)
      || (queue?.courtsCount !== undefined && !hasCourtsCount)
      || (queue?.courtNames !== undefined && !hasCourtNames)
      || (queue?.queueMatchesPerCourt !== undefined && !hasQueueMatchesPerCourt)) {
      return res.status(400).json({ error: 'Dados da fila inválidos ou incompletos' });
    }
    try {
      const db = admin.firestore();
      const cleanEmail = String(adminEmail).toLowerCase().trim();
      const requestedPin = String(suppliedAdminPin).toUpperCase().trim();
      const [eventSnap, userSnap] = await Promise.all([
        db.collection('events').doc(eventPin).get(),
        db.collection('users').doc(cleanEmail).get(),
      ]);
      const eventData = eventSnap.exists ? eventSnap.data() : null;
      const userData = userSnap.exists ? userSnap.data() : null;
      const storedPin = String(userData?.pin || '').toUpperCase().trim();
      const isAdminUser = userData?.isAdmin === true || cleanEmail === 'celsomramalho@gmail.com';
      const isUpdatingCourtConfig = queue?.courtsCount !== undefined
        || queue?.courtNames !== undefined
        || queue?.queueMatchesPerCourt !== undefined;
      const isActiveEventStaff = eventData?.active === true && storedPin === requestedPin && (
        (Array.isArray(eventData?.coAdminPins) && eventData.coAdminPins.some((pin) => String(pin).toUpperCase().trim() === requestedPin))
        || (Array.isArray(eventData?.helperPins) && eventData.helperPins.some((pin) => String(pin).toUpperCase().trim() === requestedPin))
        || (Array.isArray(eventData?.judgePins) && eventData.judgePins.some((pin) => String(pin).toUpperCase().trim() === requestedPin))
      );
      if (!eventSnap.exists || !requestedPin || storedPin !== requestedPin || (!isAdminUser && !isActiveEventStaff) || (isUpdatingCourtConfig && !isAdminUser)) {
        return res.status(403).json({ error: 'Acesso negado: usuário sem permissão para gerenciar a fila deste evento' });
      }
      const queuePatch = {};
      if (hasMatches) queuePatch.matches = sanitize(queue.matches);
      if (hasInterdictedCourts) queuePatch.interdictedCourts = sanitize(queue.interdictedCourts);
      if (hasQueueDurationHistoryResetAt) queuePatch.queueDurationHistoryResetAt = sanitize(queue.queueDurationHistoryResetAt);
      if (hasCourtsCount) queuePatch.courtsCount = queue.courtsCount;
      if (hasCourtNames) queuePatch.courtNames = sanitize(queue.courtNames);
      if (hasQueueMatchesPerCourt) queuePatch.queueMatchesPerCourt = queue.queueMatchesPerCourt;
      await eventSnap.ref.update(queuePatch);
      return res.status(200).json({ success: true });
    } catch (err) {
      console.error('Erro ao salvar fila do relógio:', err);
      return res.status(500).json({ error: `Erro interno: ${err.message}` });
    }
  }

  if (action === 'judge-queue') {
    const hasMatches = Array.isArray(queue?.matches);
    const hasPairs = Array.isArray(queue?.pairs);
    if (!eventPin || !adminEmail || !suppliedAdminPin || (!hasMatches && !hasPairs) || (queue?.matches !== undefined && !hasMatches) || (queue?.pairs !== undefined && !hasPairs)) {
      return res.status(400).json({ error: 'Dados da fila inválidos ou incompletos' });
    }
    try {
      const db = admin.firestore();
      const cleanEmail = String(adminEmail).toLowerCase().trim();
      const [eventSnap, userSnap] = await Promise.all([
        db.collection('events').doc(eventPin).get(),
        db.collection('users').doc(cleanEmail).get(),
      ]);
      const storedPin = userSnap.exists ? String(userSnap.data()?.pin || '').toUpperCase().trim() : '';
      const judgePins = eventSnap.exists ? (eventSnap.data()?.judgePins || []).map((pin) => String(pin).toUpperCase().trim()) : [];
      const requestedPin = String(suppliedAdminPin).toUpperCase().trim();
      if (!eventSnap.exists || eventSnap.data()?.active !== true || !requestedPin || requestedPin !== storedPin || !judgePins.includes(requestedPin)) {
        return res.status(403).json({ error: 'Acesso negado: usuário não é juiz ativo deste evento' });
      }
      const queuePatch = {};
      if (hasMatches) queuePatch.matches = sanitize(queue.matches);
      if (hasPairs) queuePatch.pairs = sanitize(queue.pairs);
      await eventSnap.ref.update(queuePatch);
      return res.status(200).json({ success: true });
    } catch (err) {
      console.error('Erro ao salvar fila pelo juiz:', err);
      return res.status(500).json({ error: `Erro interno: ${err.message}` });
    }
  }

  if (!event || !event.pin || !event.name) {
    return res.status(400).json({ error: "Dados do evento inválidos ou incompletos" });
  }

  if (!adminEmail) {
    return res.status(400).json({ error: "adminEmail obrigatório" });
  }

  try {
    const db = admin.firestore();

    // Validar se é admin global ou co-admin deste evento
    const existingEventDoc = await db.collection("events").doc(event.pin).get();
    const existingEventData = existingEventDoc.exists ? existingEventDoc.data() : null;
    const cleanEmail = String(adminEmail).toLowerCase().trim();
    const userDoc = await db.collection("users").doc(cleanEmail).get();
    const isAdminUser = (userDoc.exists && userDoc.data()?.isAdmin === true) || cleanEmail === "celsomramalho@gmail.com";
    const userPin = (userDoc.exists && userDoc.data()?.pin ? String(userDoc.data().pin) : '').toUpperCase().trim();
    const coAdminPins = ((existingEventData?.coAdminPins) || []).map(p => String(p).toUpperCase().trim());
    const isCoAdmin = Boolean(userPin && coAdminPins.includes(userPin) && existingEventData?.active === true);
    const helperPins = ((existingEventData?.helperPins) || []).map(p => String(p).toUpperCase().trim());
    const requestPin = String(suppliedAdminPin || '').toUpperCase().trim();
    const isHelper = Boolean(userPin && requestPin === userPin && helperPins.includes(userPin) && existingEventData?.active === true);
    const judgePins = ((existingEventData?.judgePins) || []).map(p => String(p).toUpperCase().trim());
    const isJudge = Boolean(userPin && requestPin === userPin && judgePins.includes(userPin) && existingEventData?.active === true);

    if (!isAdminUser && !isCoAdmin && !isHelper && !isJudge) {
      return res.status(403).json({ error: "Acesso negado: usuário não é administrador do evento" });
    }

    // Remover entries do documento principal (salvo em subcoleção)
    let { entries: _entries, ...eventWithoutEntries } = event;

    // Auxiliares podem salvar somente mudanças operacionais de partidas e quadras.
    if ((isHelper || isJudge) && !isAdminUser && !isCoAdmin && existingEventData) {
      eventWithoutEntries = {
        ...existingEventData,
        matches: eventWithoutEntries.matches ?? existingEventData.matches,
        pairs: eventWithoutEntries.pairs ?? existingEventData.pairs,
      };
    }

    // Se for co-admin (e não admin global), preserva blocos 1, 2 e 3 (edição exclusiva do admin global)
    if (isCoAdmin && !isAdminUser && existingEventData) {
      eventWithoutEntries = {
        ...eventWithoutEntries,
        // Bloco 1: Evento
        active: existingEventData.active,
        name: existingEventData.name,
        pin: existingEventData.pin,
        eventStatus: existingEventData.eventStatus,
        // Bloco 2: Configurações
        eventType: existingEventData.eventType,
        registrationType: existingEventData.registrationType,
        paymentType: existingEventData.paymentType,
        organizerEmail: existingEventData.organizerEmail,
        marketplaceFeePercent: existingEventData.marketplaceFeePercent,
        teamDrawType: existingEventData.teamDrawType,
        allowUserTeamFormation: existingEventData.allowUserTeamFormation,
        allowUserScoreEntry: existingEventData.allowUserScoreEntry,
        maxPlayersPerCategory: existingEventData.maxPlayersPerCategory,
        bracketDrawType: existingEventData.bracketDrawType,
        matchDrawType: existingEventData.matchDrawType,
        courtsCount: existingEventData.courtsCount,
        courtNames: existingEventData.courtNames,
        rankingMatchesPerTeam: existingEventData.rankingMatchesPerTeam,
        groupsPerBracket: existingEventData.groupsPerBracket,
        coAdminPins: existingEventData.coAdminPins,
        helperPins: eventWithoutEntries.helperPins ?? existingEventData.helperPins,
        showRegisteredParticipants: existingEventData.showRegisteredParticipants,
        // Bloco 3: Valores
        registrationFee: existingEventData.registrationFee,
        extraCategoryFee: existingEventData.extraCategoryFee,
      };
    }

    if (Array.isArray(eventWithoutEntries.pairs)) {
      eventWithoutEntries.pairs = eventWithoutEntries.pairs.map((pair) => ({
        id: pair.id,
        p1: {
          email: pair.p1?.email || '',
          name: pair.p1?.name || '',
          nickname: pair.p1?.nickname || pair.p1?.name || '',
          pin: pair.p1?.pin || '',
          gender: pair.p1?.gender || 'M',
          categoryIds: pair.p1?.categoryIds || [],
          registrationId: pair.p1?.registrationId,
          shirtSize: pair.p1?.shirtSize || 'M',
          phone: pair.p1?.phone || '',
          checkedIn: !!pair.p1?.checkedIn,
        },
        p2: {
          email: pair.p2?.email || '',
          name: pair.p2?.name || '',
          nickname: pair.p2?.nickname || pair.p2?.name || '',
          pin: pair.p2?.pin || '',
          gender: pair.p2?.gender || 'M',
          categoryIds: pair.p2?.categoryIds || [],
          registrationId: pair.p2?.registrationId,
          shirtSize: pair.p2?.shirtSize || 'M',
          phone: pair.p2?.phone || '',
          checkedIn: !!pair.p2?.checkedIn,
        },
        categoryId: pair.categoryId,
        teamNumber: pair.teamNumber,
        teamCode: pair.teamCode,
        bracket: pair.bracket,
      }));
    }

    const sanitized = sanitize({
      ...eventWithoutEntries,
      createdAt: event.createdAt || Date.now(),
    });

    await db.collection("events").doc(event.pin).set(sanitized);

    return res.status(200).json({ success: true });
  } catch (err) {
    console.error("Erro ao salvar evento:", err);
    return res.status(500).json({ error: `Erro interno: ${err.message}` });
  }
}
