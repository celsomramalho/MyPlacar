import crypto from "node:crypto";
import process from "node:process";
import admin from "firebase-admin";

if (!admin.apps.length) {
  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (serviceAccountJson) {
    try {
      admin.initializeApp({ credential: admin.credential.cert(JSON.parse(serviceAccountJson)) });
    } catch (e) {
      console.error("Erro ao inicializar Firebase Admin:", e);
    }
  }
}

function sanitize(value) {
  if (value === undefined || value === null) return value;
  if (Array.isArray(value)) return value.map(sanitize).filter((item) => item !== undefined);
  if (typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined && typeof item !== "function")
        .map(([key, item]) => [key, sanitize(item)])
    );
  }
  return value;
}

/**
 * Valida se o usuário tem privilégios de administrador global ou do evento
 */
async function checkAdminAuthorization(db, adminEmail, eventPin) {
  const cleanAdminEmail = (adminEmail || "").toLowerCase().trim();
  if (!cleanAdminEmail) return false;

  const userDoc = await db.collection("users").doc(cleanAdminEmail).get();
  const isGlobalAdmin = (userDoc.exists && userDoc.data()?.isAdmin === true) || cleanAdminEmail === "celsomramalho@gmail.com";
  if (isGlobalAdmin) return true;

  if (eventPin) {
    const eventDoc = await db.collection("events").doc(eventPin).get();
    if (eventDoc.exists) {
      const eventData = eventDoc.data();
      const userPin = userDoc.exists && userDoc.data()?.pin ? String(userDoc.data().pin).toUpperCase().trim() : "";
      const coAdminPins = (eventData?.coAdminPins || []).map((p) => String(p).toUpperCase().trim());
      if (userPin && coAdminPins.includes(userPin) && eventData?.active === true) {
        return true;
      }
    }
  }

  return false;
}

const normalizeEmail = (value) => String(value || "").trim().toLowerCase();
const accessActions = new Set([
  "passkey-register-options", "passkey-register-verify",
  "passkey-auth-options", "passkey-auth-verify",
  "watch-login-create", "watch-login-approve", "watch-login-poll",
]);

function getWebAuthnContext(req) {
  const suppliedOrigin = String(req.headers.origin || "");
  const configuredOrigins = String(process.env.WEBAUTHN_ALLOWED_ORIGINS || "")
    .split(",").map((value) => value.trim()).filter(Boolean);
  const devOrigin = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(suppliedOrigin);
  const allowedOrigins = configuredOrigins.length
    ? configuredOrigins
    : ["https://www.myplacar.app.br", "https://myplacar.app.br"];
  if (process.env.NODE_ENV !== "production" && devOrigin) allowedOrigins.push(suppliedOrigin);
  if (!allowedOrigins.includes(suppliedOrigin)) throw new Error("Origem não autorizada para autenticação biométrica");
  const originUrl = new URL(suppliedOrigin);
  const rpID = process.env.WEBAUTHN_RP_ID || (originUrl.hostname === "localhost" || originUrl.hostname === "127.0.0.1" ? originUrl.hostname : "myplacar.app.br");
  if (originUrl.hostname !== rpID && !originUrl.hostname.endsWith(`.${rpID}`)) throw new Error("Domínio de autenticação inválido");
  return { origin: suppliedOrigin, rpID };
}

async function getFirebaseIdentity(req) {
  const token = String(req.headers.authorization || "").match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return null;
  try {
    const decoded = await admin.auth().verifyIdToken(token);
    const email = normalizeEmail(decoded.email);
    if (!email) return null;
    const user = await admin.auth().getUser(decoded.uid);
    if (user.disabled) return null;
    return { uid: decoded.uid, email, name: user.displayName || email };
  } catch { return null; }
}

const hashSecret = (secret) => crypto.createHash("sha256").update(String(secret)).digest("hex");
const randomId = (bytes = 32) => crypto.randomBytes(bytes).toString("base64url");
const addMinutes = (minutes) => Date.now() + minutes * 60_000;

async function handleFirebaseAccessAction(req, res, db, body) {
  const { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } = await import("@simplewebauthn/server");
  const { action } = body;
  const challenges = db.collection("auth_challenges");
  const credentials = db.collection("auth_passkeys");
  const watchCodes = db.collection("watch_login_codes");

  if (action === "passkey-register-options") {
    const identity = await getFirebaseIdentity(req);
    if (!identity) return res.status(401).json({ error: "Entre na sua conta para cadastrar a biometria." });
    const profileSnap = await db.collection("users").doc(identity.email).get();
    if (!profileSnap.exists) return res.status(404).json({ error: "Perfil MyPlacar não encontrado para esta conta." });
    const { origin, rpID } = getWebAuthnContext(req);
    const owned = await credentials.where("uid", "==", identity.uid).get();
    const options = await generateRegistrationOptions({
      rpName: "MyPlacar", rpID, userName: identity.email, userDisplayName: identity.name,
      userID: Buffer.from(identity.uid), timeout: 60_000, attestationType: "none",
      authenticatorSelection: { residentKey: "required", userVerification: "required", authenticatorAttachment: "platform" },
      excludeCredentials: owned.docs.map((doc) => ({ id: doc.id, transports: doc.data().transports || [] })),
    });
    const challengeId = randomId();
    await challenges.doc(challengeId).set({ purpose: "register", challenge: options.challenge, uid: identity.uid, email: identity.email, origin, rpID, expiresAt: addMinutes(5) });
    return res.status(200).json({ options, challengeId });
  }

  if (action === "passkey-register-verify") {
    const identity = await getFirebaseIdentity(req);
    if (!identity) return res.status(401).json({ error: "Sua sessão Firebase expirou. Entre novamente." });
    const challengeId = String(body.challengeId || "");
    const challengeRef = challenges.doc(challengeId);
    const challengeSnap = await challengeRef.get();
    const challenge = challengeSnap.data();
    if (!challengeSnap.exists || challenge?.purpose !== "register" || challenge.uid !== identity.uid || challenge.expiresAt < Date.now()) return res.status(400).json({ error: "Solicitação biométrica expirada. Tente novamente." });
    const verified = await verifyRegistrationResponse({ response: body.response, expectedChallenge: challenge.challenge, expectedOrigin: challenge.origin, expectedRPID: challenge.rpID, requireUserVerification: true });
    if (!verified.verified || !verified.registrationInfo) return res.status(400).json({ error: "Não foi possível validar a biometria neste dispositivo." });
    const credential = verified.registrationInfo.credential;
    const credentialRef = credentials.doc(credential.id);
    await db.runTransaction(async (transaction) => {
      const [latestChallenge, existingCredential] = await Promise.all([transaction.get(challengeRef), transaction.get(credentialRef)]);
      if (!latestChallenge.exists || latestChallenge.data()?.expiresAt < Date.now()) throw new Error("Solicitação biométrica expirada. Tente novamente.");
      if (existingCredential.exists) throw new Error("Esta biometria já está cadastrada em outra conta.");
      transaction.set(credentialRef, { uid: identity.uid, email: identity.email, publicKey: Buffer.from(credential.publicKey).toString("base64"), counter: credential.counter, transports: credential.transports || [], deviceType: verified.registrationInfo.credentialDeviceType, backedUp: verified.registrationInfo.credentialBackedUp, createdAt: admin.firestore.FieldValue.serverTimestamp() });
      transaction.delete(challengeRef);
    });
    return res.status(200).json({ success: true });
  }

  if (action === "passkey-auth-options") {
    const { origin, rpID } = getWebAuthnContext(req);
    const options = await generateAuthenticationOptions({ rpID, timeout: 60_000, userVerification: "required" });
    const challengeId = randomId();
    await challenges.doc(challengeId).set({ purpose: "authenticate", challenge: options.challenge, origin, rpID, expiresAt: addMinutes(5) });
    return res.status(200).json({ options, challengeId });
  }

  if (action === "passkey-auth-verify") {
    const challengeId = String(body.challengeId || "");
    const challengeRef = challenges.doc(challengeId);
    const challengeSnap = await challengeRef.get();
    const challenge = challengeSnap.data();
    if (!challengeSnap.exists || challenge?.purpose !== "authenticate" || challenge.expiresAt < Date.now()) return res.status(400).json({ error: "Solicitação biométrica expirada. Tente novamente." });
    const credentialId = String(body.response?.id || "");
    const credentialRef = credentials.doc(credentialId);
    const credentialSnap = await credentialRef.get();
    if (!credentialSnap.exists) return res.status(401).json({ error: "Biometria não cadastrada. Entre com sua senha e cadastre este dispositivo." });
    const stored = credentialSnap.data();
    const verified = await verifyAuthenticationResponse({
      response: body.response, expectedChallenge: challenge.challenge, expectedOrigin: challenge.origin, expectedRPID: challenge.rpID,
      requireUserVerification: true,
      credential: { id: credentialId, publicKey: new Uint8Array(Buffer.from(stored.publicKey, "base64")), counter: Number(stored.counter || 0), transports: stored.transports || [] },
    });
    if (!verified.verified) return res.status(401).json({ error: "Não foi possível validar a biometria." });
    const user = await admin.auth().getUser(stored.uid);
    if (user.disabled || normalizeEmail(user.email) !== normalizeEmail(stored.email)) return res.status(403).json({ error: "Esta conta Firebase está indisponível." });
    const token = await admin.auth().createCustomToken(stored.uid);
    await db.runTransaction(async (transaction) => {
      const [latestChallenge, latestCredential] = await Promise.all([transaction.get(challengeRef), transaction.get(credentialRef)]);
      if (!latestChallenge.exists || latestChallenge.data()?.expiresAt < Date.now()) throw new Error("Solicitação biométrica expirada. Tente novamente.");
      if (!latestCredential.exists || latestCredential.data()?.uid !== stored.uid || Number(latestCredential.data()?.counter || 0) !== Number(stored.counter || 0)) throw new Error("A biometria já foi usada. Tente novamente.");
      transaction.update(credentialRef, { counter: verified.authenticationInfo.newCounter });
      transaction.delete(challengeRef);
    });
    return res.status(200).json({ customToken: token });
  }

  if (action === "watch-login-create") {
    const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    let code = "";
    for (let attempt = 0; attempt < 5; attempt += 1) {
      code = Array.from({ length: 6 }, () => alphabet[crypto.randomInt(alphabet.length)]).join("");
      const existing = await watchCodes.doc(code).get();
      if (!existing.exists) break;
      code = "";
    }
    if (!code) return res.status(503).json({ error: "Não foi possível iniciar o pareamento. Tente novamente." });
    const secret = randomId(32);
    await watchCodes.doc(code).create({ status: "pending", secretHash: hashSecret(secret), expiresAt: addMinutes(5) });
    return res.status(200).json({ code, secret, expiresInSeconds: 300 });
  }

  if (action === "watch-login-approve") {
    const identity = await getFirebaseIdentity(req);
    if (!identity) return res.status(401).json({ error: "Faça login no MyPlacar para aprovar o relógio." });
    const userProfile = await db.collection("users").doc(identity.email).get();
    if (!userProfile.exists) return res.status(404).json({ error: "Perfil MyPlacar não encontrado." });
    const code = String(body.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const codeRef = watchCodes.doc(code);
    const approved = await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(codeRef);
      const data = snap.data();
      if (!snap.exists || data?.status !== "pending" || data.expiresAt < Date.now()) return false;
      transaction.update(codeRef, { status: "approved", uid: identity.uid, email: identity.email, approvedAt: admin.firestore.FieldValue.serverTimestamp() });
      return true;
    });
    if (!approved) return res.status(404).json({ error: "Código inexistente, expirado ou já utilizado." });
    return res.status(200).json({ success: true });
  }

  if (action === "watch-login-poll") {
    const code = String(body.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const secret = String(body.secret || "");
    const codeRef = watchCodes.doc(code);
    const outcome = await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(codeRef);
      const data = snap.data();
      if (!snap.exists || !data || data.expiresAt < Date.now()) {
        if (snap.exists) transaction.delete(codeRef);
        return { status: "expired" };
      }
      const actualHash = Buffer.from(hashSecret(secret), "hex");
      const expectedHash = Buffer.from(String(data.secretHash || ""), "hex");
      if (actualHash.length !== expectedHash.length || !crypto.timingSafeEqual(actualHash, expectedHash)) return { status: "invalid" };
      if (data.status !== "approved") return { status: "pending" };
      transaction.delete(codeRef);
      return { status: "approved", uid: data.uid, email: data.email };
    });
    if (outcome.status === "invalid") return res.status(401).json({ error: "Pareamento inválido." });
    if (outcome.status === "expired") return res.status(410).json({ status: "expired", error: "O código expirou. Gere um novo no relógio." });
    if (outcome.status === "pending") return res.status(200).json({ status: "pending" });
    const user = await admin.auth().getUser(outcome.uid);
    if (user.disabled || normalizeEmail(user.email) !== normalizeEmail(outcome.email)) return res.status(403).json({ error: "Esta conta Firebase está indisponível." });
    return res.status(200).json({ status: "approved", customToken: await admin.auth().createCustomToken(outcome.uid) });
  }

  return res.status(400).json({ error: "Ação de autenticação inválida." });
}

const sponsorUserKey = (value) => crypto
  .createHmac("sha256", process.env.SPONSOR_ANALYTICS_HASH_SECRET || process.env.FIREBASE_SERVICE_ACCOUNT || "myplacar-sponsor-analytics")
  .update(String(value || "").trim().toLowerCase())
  .digest("hex");

async function handleSponsorAnalyticsAction(req, res, db, { action, eventPin, adminEmail, sponsorId }) {
  const authorization = String(req.headers.authorization || "");
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return res.status(401).json({ error: "Sessão Firebase Auth obrigatória" });
  let identity;
  try {
    const decoded = await admin.auth().verifyIdToken(token);
    const email = normalizeEmail(decoded.email);
    if (email) identity = { email, uid: decoded.uid };
  } catch {
    return res.status(401).json({ error: "Sessão Firebase Auth inválida ou expirada" });
  }
  if (!identity) return res.status(401).json({ error: "Conta Firebase sem email válido" });

  const email = identity.email;
  const eventRef = db.collection("events").doc(eventPin);

  if (action === "track-sponsor-click") {
    if (!sponsorId) return res.status(400).json({ error: "Patrocinador inválido" });
    const eventSnap = await eventRef.get();
    if (!eventSnap.exists) return res.status(404).json({ error: "Evento não encontrado" });
    const eventData = eventSnap.data() || {};
    const sponsor = (eventData.sponsors || []).find((item) => item.id === sponsorId);
    if (!sponsor || !sponsor.instagram) return res.status(404).json({ error: "Patrocinador não encontrado" });

    let matchingEntry = null;
    if (email) {
      const entrySnap = await eventRef.collection("entries").where("email", "==", email).limit(1).get();
      matchingEntry = entrySnap.docs[0]?.data() || (eventData.entries || []).find((entry) => normalizeEmail(entry.email) === email) || null;
    }
    const isRegistered = Boolean(matchingEntry && matchingEntry.disabled !== true && matchingEntry.paymentStatus !== "Cancelado");
    await eventRef.collection("sponsor_clicks").add({
      sponsorId,
      userKey: sponsorUserKey(email || identity.uid),
      registeredAtClick: isRegistered,
      clickedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return res.status(200).json({ success: true });
  }

  if (email !== normalizeEmail(adminEmail) || !(await checkAdminAuthorization(db, email, eventPin))) {
    return res.status(403).json({ error: "Acesso negado: usuário não administra este evento" });
  }

  const [eventSnap, clicksSnap, entriesSnap] = await Promise.all([
    eventRef.get(),
    eventRef.collection("sponsor_clicks").get(),
    eventRef.collection("entries").get(),
  ]);
  if (!eventSnap.exists) return res.status(404).json({ error: "Evento não encontrado" });

  const sponsors = eventSnap.data()?.sponsors || [];
  const activeRegistrations = new Map();
  const entries = [...entriesSnap.docs.map((doc) => doc.data()), ...(eventSnap.data()?.entries || [])];
  entries.forEach((entry) => {
    const normalizedEmail = normalizeEmail(entry.email);
    if (!normalizedEmail || entry.disabled === true || entry.paymentStatus === "Cancelado") return;
    const key = sponsorUserKey(normalizedEmail);
    const joinedAt = entry.joinedAt && typeof entry.joinedAt.toMillis === "function"
      ? entry.joinedAt.toMillis()
      : Number(entry.joinedAt) || 0;
    if (joinedAt > 0) activeRegistrations.set(key, Math.min(activeRegistrations.get(key) || joinedAt, joinedAt));
  });

  const stats = new Map(sponsors.map((sponsor) => [sponsor.id, {
    sponsorId: sponsor.id,
    sponsorName: sponsor.name,
    clicks: 0,
    uniqueClickers: new Set(),
    clicksFromRegistered: 0,
    clickersRegisteredAfter: new Set(),
  }]));
  clicksSnap.docs.forEach((doc) => {
    const click = doc.data();
    const item = stats.get(click.sponsorId);
    if (!item) return;
    item.clicks += 1;
    if (click.userKey) item.uniqueClickers.add(click.userKey);
    if (click.registeredAtClick === true) item.clicksFromRegistered += 1;
    const registrationTime = activeRegistrations.get(click.userKey);
    const clickTime = click.clickedAt && typeof click.clickedAt.toMillis === "function"
      ? click.clickedAt.toMillis()
      : Number(click.clickedAt) || 0;
    if (Number.isFinite(registrationTime) && registrationTime > clickTime) item.clickersRegisteredAfter.add(click.userKey);
  });

  return res.status(200).json({
    sponsors: [...stats.values()].map((item) => ({
      sponsorId: item.sponsorId,
      sponsorName: item.sponsorName,
      clicks: item.clicks,
      uniqueClickers: item.uniqueClickers.size,
      clicksFromRegistered: item.clicksFromRegistered,
      registeredAfterClick: item.clickersRegisteredAfter.size,
    })),
  });
}

/**
 * POST /api/admin-entry
 *
 * Endpoint unificado para gerenciar inscrições no painel admin (economiza slots serverless do Vercel Hobby):
 * - action === 'save' | default (quando tem entry): salva a inscrição
 * - action === 'delete': exclui a inscrição da subcoleção, histórico e duplas
 * - action === 'fix-ids': detecta e renumera IDs duplicados
 */
export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Método não permitido" });
  if (!admin.apps.length) return res.status(500).json({ error: "Firebase Admin não inicializado" });

  const body = req.body || {};
  const { action, eventPin, adminEmail } = body;

  if (accessActions.has(action)) {
    try {
      return await handleFirebaseAccessAction(req, res, admin.firestore(), body);
    } catch (error) {
      console.error("Erro na autenticação Firebase adicional:", error);
      return res.status(400).json({ error: error?.message || "Não foi possível concluir a autenticação." });
    }
  }

  const sponsorAnalyticsAction = action === "track-sponsor-click" || action === "sponsor-analytics";
  if (!eventPin || (!adminEmail && !sponsorAnalyticsAction)) {
    return res.status(400).json({ error: "eventPin e adminEmail são obrigatórios" });
  }

  try {
    const db = admin.firestore();
    if (sponsorAnalyticsAction) {
      return await handleSponsorAnalyticsAction(req, res, db, {
        action,
        eventPin,
        adminEmail,
        sponsorId: String(body.sponsorId || "").trim(),
      });
    }
    let isAuthorized = await checkAdminAuthorization(db, adminEmail, eventPin);
    let isHelperCheckIn = false;
    let isJudgeCheckIn = false;
    if (!isAuthorized && action === "check-in") {
      const cleanEmail = String(adminEmail).toLowerCase().trim();
      const requestedPin = String(body.adminPin || "").toUpperCase().trim();
      const [userSnap, eventSnap] = await Promise.all([
        db.collection("users").doc(cleanEmail).get(),
        db.collection("events").doc(eventPin).get(),
      ]);
      const storedPin = userSnap.exists ? String(userSnap.data()?.pin || "").toUpperCase().trim() : "";
      const helperPins = eventSnap.exists ? (eventSnap.data()?.helperPins || []).map((pin) => String(pin).toUpperCase().trim()) : [];
      const judgePins = eventSnap.exists ? (eventSnap.data()?.judgePins || []).map((pin) => String(pin).toUpperCase().trim()) : [];
      isHelperCheckIn = Boolean(requestedPin && requestedPin === storedPin && helperPins.includes(requestedPin) && eventSnap.data()?.active === true);
      isJudgeCheckIn = Boolean(requestedPin && requestedPin === storedPin && judgePins.includes(requestedPin) && eventSnap.data()?.active === true);
      isAuthorized = isHelperCheckIn || isJudgeCheckIn;
    }
    if (!isAuthorized) {
      return res.status(403).json({ error: "Acesso negado: usuário não é administrador deste evento" });
    }

    if (action === "category-replacement-update") {
      const eventUpdate = body.eventUpdate || {};
      const replacement = body.replacement || {};
      const entryUpdates = body.entryUpdates || {};
      const allowedUpdateKeys = new Set(["pairs", "matches", "categoryReplacements"]);
      const updateKeys = Object.keys(eventUpdate);
      const cleanActorEmail = normalizeEmail(adminEmail);
      if (!updateKeys.length || updateKeys.some((key) => !allowedUpdateKeys.has(key))
        || !Array.isArray(eventUpdate.pairs) || !Array.isArray(eventUpdate.matches)
        || !Array.isArray(eventUpdate.categoryReplacements) || !replacement.id || !replacement.categoryId
        || !entryUpdates.outgoing?.email || !entryUpdates.incoming?.email
        || !replacement.outgoing?.email || !replacement.incoming?.email) {
        return res.status(400).json({ error: "Dados da substituição inválidos ou incompletos" });
      }

      try {
        const eventRef = db.collection("events").doc(eventPin);
        const category = (await eventRef.get()).data()?.categories?.find((item) => item.id === replacement.categoryId);
        if (!category) return res.status(400).json({ error: "Categoria da substituição não encontrada" });
        const outgoingEmail = normalizeEmail(replacement.outgoing.email);
        const incomingEmail = normalizeEmail(replacement.incoming.email);
        if (!outgoingEmail || !incomingEmail || outgoingEmail === incomingEmail) {
          return res.status(400).json({ error: "Atletas inválidos para substituição" });
        }
        const outgoingRef = eventRef.collection("entries").doc(outgoingEmail);
        const incomingRef = eventRef.collection("entries").doc(incomingEmail);
        const auditRefs = [eventRef.collection("audit_logs").doc(), eventRef.collection("audit_logs").doc()];
        const summary = `Substituição na categoria ${category.name}: ${replacement.outgoing.name || replacement.outgoing.nickname || outgoingEmail} saiu e ${replacement.incoming.name || replacement.incoming.nickname || incomingEmail} entrou. Partidas concluídas e pagamentos não foram transferidos.`;

        await db.runTransaction(async (transaction) => {
          const [currentEvent, outgoingEntry, incomingEntry] = await Promise.all([
            transaction.get(eventRef),
            transaction.get(outgoingRef),
            transaction.get(incomingRef),
          ]);
          if (!currentEvent.exists || !outgoingEntry.exists) {
            throw new Error("Não foi possível validar as inscrições da substituição. Atualize a tela e tente novamente.");
          }
          const outgoingUpdateEmail = normalizeEmail(entryUpdates.outgoing.email);
          const incomingUpdateEmail = normalizeEmail(entryUpdates.incoming.email);
          if (outgoingUpdateEmail !== outgoingEmail || incomingUpdateEmail !== incomingEmail) {
            throw new Error("Os dados das inscrições não correspondem aos atletas da substituição.");
          }
          const outgoingCategoryIds = entryUpdates.outgoing.categoryIds || [];
          const incomingCategoryIds = entryUpdates.incoming.categoryIds || [];
          const isOutgoingCancelled = entryUpdates.outgoing.disabled === true || entryUpdates.outgoing.paymentStatus === "Cancelado";
          if ((!isOutgoingCancelled && outgoingCategoryIds.includes(replacement.categoryId)) || !incomingCategoryIds.includes(replacement.categoryId)) {
            throw new Error("As inscrições ainda não refletem a categoria substituída.");
          }
          const existingIncoming = incomingEntry.exists ? incomingEntry.data() : null;
          if (existingIncoming && ((existingIncoming.disabled === true || existingIncoming.paymentStatus === "Cancelado")
            || (existingIncoming.categoryIds || []).includes(replacement.categoryId))) {
            throw new Error("O substituto já possui uma inscrição incompatível nesta categoria. Atualize os dados e tente novamente.");
          }
          const replacementRecords = eventUpdate.categoryReplacements;
          if (!replacementRecords.some((item) => item.id === replacement.id && item.categoryId === replacement.categoryId)) {
            throw new Error("Registro de substituição inválido.");
          }
          transaction.update(eventRef, sanitize(eventUpdate));
          transaction.set(outgoingRef, sanitize(entryUpdates.outgoing));
          transaction.set(incomingRef, sanitize(entryUpdates.incoming));
          [replacement.outgoing, replacement.incoming].forEach((participant, index) => {
            const participantEmail = normalizeEmail(participant.email);
            const isOutgoing = index === 0;
            transaction.set(auditRefs[index], {
              id: auditRefs[index].id,
              eventPin,
              registrationEmail: participantEmail,
              registrationPin: participant.pin || null,
              registrationId: participant.registrationId || null,
              participantName: participant.name || participant.nickname || null,
              categoryId: replacement.categoryId,
              actorEmail: cleanActorEmail,
              actorRole: "admin_or_coadmin",
              action: "category_registration_replaced",
              changedFields: [],
              summary,
              before: isOutgoing ? { role: "saiu", categoryId: replacement.categoryId } : null,
              after: isOutgoing ? null : { role: "entrou", categoryId: replacement.categoryId },
              source: "live",
              createdAt: admin.firestore.FieldValue.serverTimestamp(),
            });
          });
        });
        return res.status(200).json({ success: true });
      } catch (error) {
        console.error("Erro ao salvar substituição de atleta:", error);
        return res.status(500).json({ error: error?.message || "Não foi possível salvar a substituição." });
      }
    }

    if (action === "clear-checkin-history") {
      const eventRef = db.collection("events").doc(eventPin);
      const currentEventSnap = await eventRef.get();
      if (currentEventSnap.data()?.raffleSettings?.scope === "event") {
        return res.status(200).json({ success: true, cleaned: 0, preservedForEventRaffle: true });
      }
      const migrationRef = eventRef.collection("maintenance_migrations").doc("checkin_history_v1");
      const migrationSnap = await migrationRef.get();
      if (migrationSnap.exists) return res.status(200).json({ success: true, cleaned: 0, alreadyDone: true });

      const dateParts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
      }).formatToParts(new Date());
      const datePart = (type) => dateParts.find((part) => part.type === type)?.value || "";
      const today = `${datePart("year")}-${datePart("month")}-${datePart("day")}`;
      const entriesSnap = await eventRef.collection("entries").get();
      const entriesWithHistory = entriesSnap.docs.filter((doc) => Array.isArray(doc.data()?.checkInDates));
      for (let offset = 0; offset < entriesWithHistory.length; offset += 450) {
        const batch = db.batch();
        entriesWithHistory.slice(offset, offset + 450).forEach((doc) => {
          const data = doc.data();
          const preserveToday = data.checkedIn === true && !data.checkInDate && data.checkInDates.includes(today);
          batch.update(doc.ref, {
            checkInDates: admin.firestore.FieldValue.delete(),
            ...(preserveToday ? { checkInDate: today } : {}),
          });
        });
        await batch.commit();
      }

      const eventSnap = await eventRef.get();
      const eventData = eventSnap.data();
      if (Array.isArray(eventData?.entries)) {
        await eventRef.update({ entries: eventData.entries.map((entry) => {
          const preserveToday = entry.checkedIn === true && !entry.checkInDate && Array.isArray(entry.checkInDates) && entry.checkInDates.includes(today);
          const { checkInDates, ...cleanEntry } = entry;
          return preserveToday ? { ...cleanEntry, checkInDate: today } : cleanEntry;
        }) });
      }
      await migrationRef.set({ completedAt: admin.firestore.FieldValue.serverTimestamp(), cleaned: entriesWithHistory.length });
      return res.status(200).json({ success: true, cleaned: entriesWithHistory.length });
    }

    if (action === "check-in") {
      const entry = body.entry || {};
      const cleanEmail = String(entry.email || "").toLowerCase().trim();
      if (!cleanEmail || typeof entry.checkedIn !== "boolean") {
        return res.status(400).json({ error: "Dados de check-in inválidos" });
      }
      const eventSnap = await db.collection("events").doc(eventPin).get();
      const eventData = eventSnap.exists ? eventSnap.data() : null;
      const dateParts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
      }).formatToParts(new Date());
      const datePart = (type) => dateParts.find((part) => part.type === type)?.value || "";
      const today = `${datePart("year")}-${datePart("month")}-${datePart("day")}`;
      const startDate = eventData?.tournamentStartDate;
      const endDate = eventData?.tournamentEndDate;
      const validDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
      const isWithinTournamentDates = validDate(startDate) && validDate(endDate) && today >= startDate && today <= endDate;
      if (!eventData || !isWithinTournamentDates) {
        return res.status(403).json({ error: "Check-in indisponível fora do período do torneio" });
      }
      const entryRef = db.collection("events").doc(eventPin).collection("entries").doc(cleanEmail);
      const auditRef = db.collection("events").doc(eventPin).collection("audit_logs").doc();
      let entryNotFound = false;
      await db.runTransaction(async (transaction) => {
        const existingEntry = await transaction.get(entryRef);
        if (!existingEntry.exists) {
          entryNotFound = true;
          return;
        }
        const data = existingEntry.data();
        const checkInDates = new Set(Array.isArray(data.checkInDates) ? data.checkInDates : []);
        if (entry.checkedIn) checkInDates.add(today);
        else checkInDates.delete(today);
        transaction.set(entryRef, {
          checkedIn: entry.checkedIn,
          checkInDate: entry.checkedIn ? today : null,
          checkInDates: Array.from(checkInDates),
        }, { merge: true });
        transaction.set(auditRef, {
          id: auditRef.id,
          eventPin,
          registrationEmail: cleanEmail,
          registrationId: data.registrationId ?? null,
          participantName: data.name || data.nickname || null,
          actorEmail: String(adminEmail).toLowerCase().trim(),
          actorRole: isHelperCheckIn ? "event_helper" : isJudgeCheckIn ? "event_judge" : "admin_or_coadmin",
          action: "checkin_changed",
          changedFields: ["checkedIn", "checkInDate"],
          before: { checkedIn: Boolean(data.checkedIn), checkInDate: data.checkInDate || null },
          after: { checkedIn: entry.checkedIn, checkInDate: entry.checkedIn ? today : null },
          source: "live",
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      });
      if (entryNotFound) return res.status(404).json({ error: "Inscrição não localizada" });
      return res.status(200).json({ success: true });
    }

    if (action === "backfill-audit-notices") {
      const eventRef = db.collection("events").doc(eventPin);
      const migrationRef = eventRef.collection("audit_migrations").doc("communications_v1");
      const migrationSnap = await migrationRef.get();
      if (migrationSnap.exists) return res.status(200).json({ success: true, migrated: 0, alreadyDone: true });

      const [entriesSnap, noticesSnap] = await Promise.all([
        eventRef.collection("entries").get(),
        db.collection("communications").where("eventPin", "==", eventPin).get(),
      ]);
      const entries = entriesSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
      const legacyNoticeTypes = new Set(["event_registration_created", "registration_confirmed", "pre_registration", "event_payment_created", "payment_created", "new_category", "registration_deleted", "pending_payment"]);
      const notices = noticesSnap.docs.filter((doc) => {
        const type = String(doc.data()?.notificationType || "");
        return legacyNoticeTypes.has(type);
      });
      let batch = db.batch();
      let writes = 0;
      let migrated = 0;
      const flush = async () => {
        if (writes) await batch.commit();
        batch = db.batch();
        writes = 0;
      };
      for (const noticeDoc of notices) {
        const notice = noticeDoc.data();
        const targetEmail = String(notice.targetUserEmail || "").trim().toLowerCase();
        const targetPin = String(notice.targetUserPin || "").trim().toUpperCase();
        const registrationId = notice.registrationId ?? null;
        const useRecipientAsParticipant = !/event_(registration|payment)_created/i.test(String(notice.notificationType || ""));
        const entry = entries.find((item) =>
          (registrationId && String(item.registrationId) === String(registrationId)) ||
          (useRecipientAsParticipant && targetEmail && String(item.email || "").toLowerCase() === targetEmail) ||
          (useRecipientAsParticipant && targetPin && String(item.pin || "").toUpperCase() === targetPin)
        );
        const auditRef = eventRef.collection("audit_logs").doc(`legacy_${noticeDoc.id}`);
        batch.set(auditRef, {
          id: auditRef.id,
          eventPin,
          registrationEmail: entry?.email ? String(entry.email).toLowerCase() : null,
          registrationId: registrationId ?? entry?.registrationId ?? null,
          participantName: entry?.name || entry?.nickname || null,
          actorEmail: null,
          actorRole: "unknown",
          action: notice.notificationType || "legacy_notice",
          changedFields: [],
          before: null,
          after: null,
          summary: String(notice.content || notice.title || "Aviso histórico"),
          originalTitle: notice.title || null,
          originalCreatedAt: notice.createdAt || null,
          source: "legacy_notice",
          reconstructed: true,
          confidence: entry ? "matched" : "event_only",
          sourceCommunicationId: noticeDoc.id,
          createdAt: notice.createdAt || Date.now(),
        }, { merge: true });
        migrated++;
        writes++;
        if (writes >= 400) await flush();
      }
      batch.set(migrationRef, { completedAt: Date.now(), migrated, source: "communications" });
      writes++;
      await flush();
      return res.status(200).json({ success: true, migrated });
    }

    // ───────────────────────────────────────────────
    // 1. ACTION: DELETE
    // ───────────────────────────────────────────────
    if (action === "delete" || (!action && body.entryEmail && !body.entry)) {
      const { entryEmail, entryPin } = body;
      if (!entryEmail && !entryPin) {
        return res.status(400).json({ error: "entryEmail ou entryPin obrigatório para exclusão" });
      }

      const cleanEmail = entryEmail ? entryEmail.toLowerCase().trim() : null;
      const cleanPin = entryPin ? entryPin.toUpperCase().trim() : null;
      const entriesRef = db.collection("events").doc(eventPin).collection("entries");
      const docsToDelete = new Set();

      if (cleanEmail) docsToDelete.add(cleanEmail);
      if (cleanPin) docsToDelete.add(cleanPin);

      if (cleanEmail) {
        const snapByEmail = await entriesRef.where("email", "==", cleanEmail).get();
        snapByEmail.forEach((d) => docsToDelete.add(d.id));
      }
      if (cleanPin) {
        const snapByPin = await entriesRef.where("pin", "==", cleanPin).get();
        snapByPin.forEach((d) => docsToDelete.add(d.id));
      }

      const batch = db.batch();
      for (const docId of docsToDelete) {
        const entryRef = entriesRef.doc(docId);
        const existingEntry = await entryRef.get();
        if (existingEntry.exists) {
          const data = existingEntry.data();
          const auditRef = db.collection("events").doc(eventPin).collection("audit_logs").doc();
          batch.set(auditRef, {
            id: auditRef.id,
            eventPin,
            registrationEmail: String(data.email || "").toLowerCase() || null,
            registrationId: data.registrationId ?? null,
            participantName: data.name || data.nickname || null,
            actorEmail: String(adminEmail).toLowerCase().trim(),
            actorRole: "admin_or_coadmin",
            action: "registration_deleted",
            changedFields: ["$registration"],
            before: { categoryIds: data.categoryIds || [], paymentStatus: data.paymentStatus || null, payments: (data.payments || []).map((payment) => ({ id: payment.id || null, amount: payment.amount ?? null, date: payment.date ?? null, status: payment.status ?? null, receipt: Boolean(payment.receiptUrl), receiptName: payment.receiptFileName || payment.receiptName || null })) },
            after: null,
            source: "live",
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        }
        batch.delete(entryRef);
      }

      if (cleanEmail) {
        const userRegRef = db.collection("user_registrations").doc(cleanEmail).collection("events").doc(eventPin);
        batch.delete(userRegRef);
      }

      await batch.commit();

      // Limpa duplas em event.pairs se o participante excluído estiver escalado
      try {
        const eventDocRef = db.collection("events").doc(eventPin);
        const eventSnap = await eventDocRef.get();
        if (eventSnap.exists) {
          const currentPairs = eventSnap.data()?.pairs;
          if (Array.isArray(currentPairs) && currentPairs.length > 0) {
            const updatedPairs = currentPairs.filter((p) => {
              const p1Pin = p.p1?.pin?.toUpperCase().trim();
              const p2Pin = p.p2?.pin?.toUpperCase().trim();
              const p1Email = p.p1?.email?.toLowerCase().trim();
              const p2Email = p.p2?.email?.toLowerCase().trim();

              if (cleanPin && (p1Pin === cleanPin || p2Pin === cleanPin)) return false;
              if (cleanEmail && (p1Email === cleanEmail || p2Email === cleanEmail)) return false;
              return true;
            });

            if (updatedPairs.length !== currentPairs.length) {
              await eventDocRef.update({ pairs: updatedPairs });
            }
          }
        }
      } catch (pairErr) {
        console.warn("Aviso ao limpar pairs após exclusão:", pairErr);
      }

      return res.status(200).json({ success: true, deletedDocs: Array.from(docsToDelete) });
    }

    // ───────────────────────────────────────────────
    // 2. ACTION: FIX-IDS
    // ───────────────────────────────────────────────
    if (action === "fix-ids") {
      const snap = await db.collection("events").doc(eventPin).collection("entries").get();
      if (snap.empty) return res.status(200).json({ message: "Nenhuma entry encontrada", fixes: [] });

      const entries = snap.docs.map((d) => ({ _docId: d.id, ...d.data() }));
      const sorted = [...entries].sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));

      const idCount = {};
      for (const e of sorted) {
        const id = Number(e.registrationId);
        if (!isNaN(id) && id > 0) {
          idCount[id] = (idCount[id] || 0) + 1;
        }
      }

      const safeIds = new Set(Object.keys(idCount).filter((k) => idCount[k] === 1).map(Number));
      const maxSafeId = safeIds.size > 0 ? Math.max(...safeIds) : 0;
      let nextSeq = maxSafeId + 1;
      const getNextAvailableId = () => {
        while (safeIds.has(nextSeq)) nextSeq++;
        safeIds.add(nextSeq);
        return nextSeq++;
      };

      const fixes = [];
      const batch = db.batch();

      for (const entry of sorted) {
        const id = Number(entry.registrationId);
        const isDuplicate = idCount[id] > 1;
        const isMissing = isNaN(id) || id <= 0;

        if (isMissing || isDuplicate) {
          if (isDuplicate) {
            idCount[id]--;
            if (idCount[id] >= 1) {
              const newId = getNextAvailableId();
              const ref = db.collection("events").doc(eventPin).collection("entries").doc(entry._docId);
              batch.update(ref, { registrationId: newId });
              fixes.push({
                email: entry._docId,
                name: entry.name || entry.nickname || entry._docId,
                oldId: entry.registrationId,
                newId,
              });
            }
          } else {
            const newId = getNextAvailableId();
            const ref = db.collection("events").doc(eventPin).collection("entries").doc(entry._docId);
            batch.update(ref, { registrationId: newId });
            fixes.push({
              email: entry._docId,
              name: entry.name || entry.nickname || entry._docId,
              oldId: entry.registrationId ?? null,
              newId,
            });
          }
        }
      }

      if (fixes.length > 0) {
        await batch.commit();
      }

      return res.status(200).json({
        message: fixes.length > 0 ? `${fixes.length} inscrição(ões) corrigida(s)` : "Nenhuma correção necessária",
        fixes,
      });
    }

    // ───────────────────────────────────────────────
    // 3. ACTION: SAVE (default)
    // ───────────────────────────────────────────────
    const { entry } = body;
    if (!entry || !entry.email) {
      return res.status(400).json({ error: "Dados da inscrição incompletos para salvamento" });
    }

    const eventRef = db.collection("events").doc(eventPin);
    const entryRef = eventRef.collection("entries").doc(entry.email.toLowerCase().trim());
    const auditRef = eventRef.collection("audit_logs").doc();
    await db.runTransaction(async (transaction) => {
      const [eventSnapshot, current] = await Promise.all([transaction.get(eventRef), transaction.get(entryRef)]);
      const eventData = eventSnapshot.data() || {};
      const categories = Array.isArray(eventData.categories) ? eventData.categories : [];
      const selectedCategoryIds = Array.isArray(entry.categoryIds) ? entry.categoryIds : [];
      const beforeData = current.exists ? current.data() : {};
      const categorySelectionChanged = !current.exists || JSON.stringify(beforeData.categoryIds || []) !== JSON.stringify(selectedCategoryIds);
      if (categories.length && categorySelectionChanged && (!selectedCategoryIds.length || selectedCategoryIds.some((id) => !categories.some((category) => category.id === id)))) {
        throw new Error("A inscrição precisa ter ao menos uma categoria válida do evento.");
      }
      const normalizedDrawType = String(eventData.teamDrawType || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      const requiresPartner = categorySelectionChanged && normalizedDrawType.includes("pre") && selectedCategoryIds.some((id) => categories.some((category) => category.id === id && category.format === "Duplas" && category.requiresPartner !== false));
      if (requiresPartner && selectedCategoryIds.some((id) => {
        const category = categories.find((item) => item.id === id);
        if (!category || category.format !== "Duplas" || category.requiresPartner === false) return false;
        const partner = entry.categoryPartners?.[id];
        return !(partner?.name && partner?.email && partner?.phone);
      })) throw new Error("Informe os dados do parceiro para cada categoria de duplas pré-definidas.");
      const tracked = ["categoryIds", "categoryPartners", "partnerName", "partnerEmail", "partnerPhone", "paymentStatus", "payments", "dueAmount", "paidAmount", "checkedIn", "checkInDate", "checkInDates", "disabled", "disabledReason"];
      const cleanForAudit = (value, field) => field === "payments" && Array.isArray(value)
        ? value.map((payment) => ({ id: payment.id || null, amount: payment.amount ?? null, date: payment.date ?? null, status: payment.status ?? null, provider: payment.provider ?? null, receipt: Boolean(payment.receiptUrl), receiptName: payment.receiptFileName || payment.receiptName || null }))
        : value ?? null;
      const changedFields = tracked.filter((field) => JSON.stringify(cleanForAudit(beforeData[field], field)) !== JSON.stringify(cleanForAudit(entry[field], field)));
      if (!current.exists) changedFields.unshift("$registration");
      transaction.set(entryRef, sanitize(entry));
      if (changedFields.length) {
        transaction.set(auditRef, {
          id: auditRef.id,
          eventPin,
          registrationEmail: String(entry.email).toLowerCase().trim(),
          registrationId: entry.registrationId ?? beforeData.registrationId ?? null,
          participantName: entry.name || entry.nickname || beforeData.name || beforeData.nickname || null,
          actorEmail: String(adminEmail).toLowerCase().trim(),
          actorRole: "admin_or_coadmin",
          action: current.exists ? "registration_updated" : "registration_created",
          changedFields,
          before: Object.fromEntries(changedFields.filter((field) => tracked.includes(field)).map((field) => [field, cleanForAudit(beforeData[field], field)])),
          after: Object.fromEntries(changedFields.filter((field) => tracked.includes(field)).map((field) => [field, cleanForAudit(entry[field], field)])),
          source: "live",
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        const oldPaymentIds = new Set((beforeData.payments || []).map((payment) => payment.id).filter(Boolean));
        const hasNewPayment = (entry.payments || []).some((payment) => payment.id && !oldPaymentIds.has(payment.id));
        const important = changedFields.some((field) => ["categoryIds", "categoryPartners", "partnerName", "partnerEmail", "partnerPhone", "paymentStatus"].includes(field) || (field === "payments" && !hasNewPayment));
        if (important && current.exists && !String(entry.email).toLowerCase().includes("@simplificada.local")) {
          const categoryNames = selectedCategoryIds.map((id) => categories.find((category) => category.id === id)?.name).filter(Boolean);
          const communicationRef = db.collection("communications").doc();
          const hasCategoryChange = changedFields.some((field) => ["categoryIds", "categoryPartners"].includes(field));
          transaction.set(communicationRef, {
            type: "message",
            title: hasCategoryChange ? "Inscrição atualizada pela organização" : "Pagamento atualizado pela organização",
            content: `A organização atualizou ${hasCategoryChange ? "categorias/parceiro" : "o pagamento"} da sua inscrição no evento ${eventData.name || eventPin}${categoryNames.length ? `. Categorias atuais: ${categoryNames.join(", ")}` : ""}.`,
            authorId: "system",
            authorName: eventData.name || "Organização",
            createdAt: Date.now(),
            targetUserId: String(entry.email).toLowerCase().trim(),
            targetUserEmail: String(entry.email).toLowerCase().trim(),
            targetUserPin: entry.pin || "",
            isPinned: false,
            readBy: [],
            eventPin,
            notificationType: "event_registration_updated_by_admin",
            registrationId: entry.registrationId || null,
            auditId: auditRef.id,
          });
        }
      }
    });

    return res.status(200).json({ success: true });
  } catch (error) {
    console.error("Erro na rota /api/admin-entry:", error);
    return res.status(500).json({ error: `Erro interno: ${error.message}` });
  }
}
