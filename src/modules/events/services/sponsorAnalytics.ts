import { getAuthInstance } from '@infra/firebase/authClient';

interface SponsorAnalyticsRow {
  sponsorId: string;
  sponsorName: string;
  clicks: number;
  uniqueClickers: number;
  clicksFromRegistered: number;
  registeredAfterClick: number;
}

interface SponsorCredentials {
  email?: string;
}

const postSponsorAnalytics = async <T>(body: Record<string, unknown>, credentials: SponsorCredentials): Promise<T> => {
  const userEmail = credentials.email?.trim().toLowerCase();
  const auth = getAuthInstance();
  if (auth) await auth.authStateReady();
  const user = auth?.currentUser;
  const token = user && user.email?.trim().toLowerCase() === userEmail
    ? await user.getIdToken()
    : undefined;
  if (!token) {
    throw new Error('Sua sessão do MyPlacar expirou. Entre novamente com sua conta Firebase; não é necessário fazer login no Instagram.');
  }
  const response = await fetch('/api/admin-entry', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      ...body,
    }),
  });
  const result = await response.json().catch(() => ({}));
  if (response.status === 401) {
    throw new Error('Sua sessão do MyPlacar expirou. Entre novamente com sua conta Firebase. O login do Instagram é independente.');
  }
  if (response.status === 403) {
    throw new Error('Sua conta não tem permissão de administrador para ver as métricas deste evento.');
  }
  if (!response.ok) throw new Error(result.error || 'Não foi possível carregar as métricas de patrocinadores.');
  return result as T;
};

export const trackSponsorInstagramClick = async (eventPin: string, sponsorId: string, credentials: SponsorCredentials): Promise<void> => {
  try {
    await postSponsorAnalytics({ action: 'track-sponsor-click', eventPin, sponsorId }, credentials);
  } catch (error) {
    console.warn('Não foi possível registrar o clique no Instagram do patrocinador:', error);
  }
};

export const fetchSponsorAnalytics = async (eventPin: string, adminEmail: string): Promise<SponsorAnalyticsRow[]> => {
  const result = await postSponsorAnalytics<{ sponsors: SponsorAnalyticsRow[] }>({
    action: 'sponsor-analytics',
    eventPin,
    adminEmail,
  }, { email: adminEmail });
  return result.sponsors || [];
};
