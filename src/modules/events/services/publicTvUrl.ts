const PUBLIC_APP_URL = 'https://www.myplacar.app.br/';

export const buildPublicTvUrl = (eventPin: string): string => {
  // Firestore document IDs are case-sensitive; preserve the exact event PIN.
  return `${PUBLIC_APP_URL}tv=${encodeURIComponent(eventPin)}`;
};
