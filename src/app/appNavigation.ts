import type { Screen } from '../types.ts';

export const getUrlParams = () => new URLSearchParams(globalThis.location.search);

export const getPublicTvPin = (url: URL = new URL(globalThis.location.href)): string | null => {
  const queryPin = url.searchParams.get('tv');
  if (queryPin?.trim()) return queryPin;
  const pathMatch = url.pathname.match(/\/tv=([^/]+)\/?$/i);
  if (!pathMatch) return null;
  try {
    return decodeURIComponent(pathMatch[1]);
  } catch {
    return pathMatch[1];
  }
};

/** A sessão local não autentica uma conta: apenas Firebase Auth libera a área autenticada. */
export const getInitialScreen = (): Screen => {
  try {
    const _viewMode = new URLSearchParams(window.location.search).get('viewMode');
    const _viewPin = new URLSearchParams(window.location.search).get('viewPin');
    const _viewMatch = new URLSearchParams(window.location.search).get('viewMatch');
    if (getPublicTvPin(new URL(window.location.href))?.trim()) return 'public-tv';
    if (_viewPin && _viewMode === 'scoreboard') {
      return 'public-scoreboard';
    }
    if (_viewMatch || _viewPin) {
      return 'spectator';
    }

    const params = getUrlParams();
    if (params.get('mode') === 'resetPassword' || params.get('oobCode')) return 'auth';

    return 'auth';
  } catch {
    return 'auth';
  }
};
