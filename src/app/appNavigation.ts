import type { Screen } from '../types.ts';

export const getUrlParams = () => new URLSearchParams(globalThis.location.search);

/** A sessão local não autentica uma conta: apenas Firebase Auth libera a área autenticada. */
export const getInitialScreen = (): Screen => {
  try {
    const _viewMode = new URLSearchParams(window.location.search).get('viewMode');
    const _viewPin = new URLSearchParams(window.location.search).get('viewPin');
    const _viewMatch = new URLSearchParams(window.location.search).get('viewMatch');
    const tvPin = new URLSearchParams(window.location.search).get('tv');
    if (tvPin?.trim()) return 'public-tv';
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
