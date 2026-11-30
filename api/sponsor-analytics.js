import crypto from "node:crypto";
import process from "node:process";
import admin from "firebase-admin";

if (!admin.apps.length) {
  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (serviceAccountJson) {
    try {
      admin.initializeApp({ credential: admin.credential.cert(JSON.parse(serviceAccountJson)) });
    } catch (error) {
      console.error("Erro ao inicializar Firebase Admin:", error);
    }
  }
}

const normalizeEmail = (value) => String(value || "").trim().toLowerCase();
const userKeyForEmail = (email) => crypto
  .createHmac("sha256", process.env.SPONSOR_ANALYTICS_HASH_SECRET || process.env.FIREBASE_SERVICE_ACCOUNT || "myplacar-sponsor-analytics")
  .update(normalizeEmail(email))
  .digest("hex");

async function getAuthenticatedUser(req) {
  const authorization = String(req.headers.authorization || "");
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return null;
  try {
    return await admin.auth().verifyIdToken(token);
  } catch {
    return null;
  }
}

async function isEventAdmin(db, email, eventPin) {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail) return false;
  const userSnap = await db.collection("users").doc(cleanEmail).get();
  if ((userSnap.exists && userSnap.data()?.isAdmin === true) || cleanEmail === "celsomramalho@gmail.com") return true;

  const eventSnap = await db.collection("events").doc(eventPin).get();
  if (!eventSnap.exists) return false;
  const userPin = String(userSnap.data()?.pin || "").toUpperCase().trim();
  const coAdminPins = (eventSnap.data()?.coAdminPins || []).map((pin) => String(pin).toUpperCase().trim());
  return Boolean(userPin && coAdminPins.includes(userPin));
}

function isActiveEntry(entry) {
  return Boolean(entry && entry.disabled !== true && entry.paymentStatus !== "Cancelado");
}

function toMillis(value) {
  if (value && typeof value.toMillis === "function") return value.toMillis();
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Método não permitido" });
  if (!admin.apps.length) return res.status(500).json({ error: "Firebase Admin não inicializado" });

  const body = req.body || {};
  const eventPin = String(body.eventPin || "").trim().toUpperCase();
  if (!eventPin || eventPin.includes("/")) return res.status(400).json({ error: "Evento inválido" });

  try {
    const db = admin.firestore();
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: "Autenticação necessária" });
    const email = normalizeEmail(user.email);

    if (body.action === "track-click") {
      const sponsorId = String(body.sponsorId || "").trim();
      if (!sponsorId) return res.status(400).json({ error: "Patrocinador inválido" });

      const eventRef = db.collection("events").doc(eventPin);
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

      await eventRef.collection("sponsor_clicks").add({
        sponsorId,
        userKey: userKeyForEmail(email || user.uid),
        registeredAtClick: isActiveEntry(matchingEntry),
        clickedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return res.status(200).json({ success: true });
    }

    if (body.action === "report") {
      if (normalizeEmail(user.email) !== normalizeEmail(body.adminEmail) || !(await isEventAdmin(db, email, eventPin))) {
        return res.status(403).json({ error: "Acesso negado: usuário não administra este evento" });
      }

      const eventRef = db.collection("events").doc(eventPin);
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
        if (!normalizedEmail || !isActiveEntry(entry)) return;
        const key = userKeyForEmail(normalizedEmail);
        const joinedAt = toMillis(entry.joinedAt);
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
        const clickTime = toMillis(click.clickedAt);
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

    return res.status(400).json({ error: "Ação inválida" });
  } catch (error) {
    console.error("Erro nas métricas de patrocinadores:", error);
    return res.status(500).json({ error: "Não foi possível processar as métricas de patrocinadores" });
  }
}
