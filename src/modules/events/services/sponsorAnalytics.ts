import { getAuthInstance } from '@infra/firebase/authClient';

interface SponsorAnalyticsRow {
  sponsorId: string;
  sponsorName: string;
  clicks: number;
  uniqueClickers: number;
  clicksFromRegistered: number;
  registeredAfterClick: number;
}

const postSponsorAnalytics = async <T>(body: Record<string, unknown>): Promise<T> => {
  const user = getAuthInstance()?.currentUser;
  if (!user) throw new Error('Faça login para continuar.');
  const token = await user.getIdToken();
  const response = await fetch('/api/admin-entry', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Não foi possível carregar as métricas de patrocinadores.');
  return result as T;
};

export const trackSponsorInstagramClick = async (eventPin: string, sponsorId: string): Promise<void> => {
  try {
  await postSponsorAnalytics({ action: 'track-sponsor-click', eventPin, sponsorId });
  } catch (error) {
    console.warn('Não foi possível registrar o clique no Instagram do patrocinador:', error);
  }
};

export const fetchSponsorAnalytics = async (eventPin: string, adminEmail: string): Promise<SponsorAnalyticsRow[]> => {
  const result = await postSponsorAnalytics<{ sponsors: SponsorAnalyticsRow[] }>({
    action: 'sponsor-analytics',
    eventPin,
    adminEmail,
  });
  return result.sponsors || [];
};
