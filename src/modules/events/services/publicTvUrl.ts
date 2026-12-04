const PUBLIC_APP_URL = 'https://www.myplacar.app.br/';

export const buildPublicTvUrl = (eventPin: string, referrerPin?: string, referrerName?: string): string => {
  // Firestore document IDs are case-sensitive; preserve the exact event PIN.
  const url = new URL(`tv=${encodeURIComponent(eventPin)}`, PUBLIC_APP_URL);
  if (referrerPin?.trim()) url.searchParams.set('pin_ref', referrerPin.trim().toUpperCase());
  if (referrerName?.trim()) url.searchParams.set('ref', referrerName.trim());
  return url.toString();
};
