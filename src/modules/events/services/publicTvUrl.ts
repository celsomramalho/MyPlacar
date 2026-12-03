const PUBLIC_APP_URL = 'https://www.myplacar.app.br/';

export const buildPublicTvUrl = (eventPin: string): string => {
  const url = new URL(PUBLIC_APP_URL);
  url.searchParams.set('tv', eventPin.trim().toUpperCase());
  return url.toString();
};
