const PUBLIC_APP_URL = 'https://www.myplacar.app.br/';

export const buildPublicTvUrl = (eventPin: string): string => {
  const url = new URL(PUBLIC_APP_URL);
  // Firestore document IDs are case-sensitive; preserve the exact event PIN.
  url.searchParams.set('tv', eventPin);
  return url.toString();
};
