import type { Super8PredictorSettings, Super8PredictorSettingsByFormat } from '../types';

export const DEFAULT_SUPER8_PREDICTOR_SETTINGS: Super8PredictorSettings = {
  initialMu: 25,
  initialSigma: 8.333,
  beta: 8.333,
  tau: 0.083,
  weakPartnerPenalty: 0.15,
  simulations: 1_000,
  winningScoreWeights: { 4: 64, 5: 39, 6: 19, 7: 4 },
};

const boundedNumber = (value: unknown, fallback: number, min: number, max: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
};

export const resolveSuper8PredictorSettings = (
  settings?: Partial<Super8PredictorSettings> | null,
): Super8PredictorSettings => {
  const defaults = DEFAULT_SUPER8_PREDICTOR_SETTINGS;
  const weights = settings?.winningScoreWeights;
  const resolvedWeights = {
    4: Math.round(boundedNumber(weights?.[4], defaults.winningScoreWeights[4], 0, 1_000_000)),
    5: Math.round(boundedNumber(weights?.[5], defaults.winningScoreWeights[5], 0, 1_000_000)),
    6: Math.round(boundedNumber(weights?.[6], defaults.winningScoreWeights[6], 0, 1_000_000)),
    7: Math.round(boundedNumber(weights?.[7], defaults.winningScoreWeights[7], 0, 1_000_000)),
  };

  if (Object.values(resolvedWeights).every((weight) => weight === 0)) {
    resolvedWeights[4] = defaults.winningScoreWeights[4];
    resolvedWeights[5] = defaults.winningScoreWeights[5];
    resolvedWeights[6] = defaults.winningScoreWeights[6];
    resolvedWeights[7] = defaults.winningScoreWeights[7];
  }

  return {
    initialMu: boundedNumber(settings?.initialMu, defaults.initialMu, 0, 100),
    initialSigma: boundedNumber(settings?.initialSigma, defaults.initialSigma, 0.01, 100),
    beta: boundedNumber(settings?.beta, defaults.beta, 0.01, 100),
    tau: boundedNumber(settings?.tau, defaults.tau, 0, 20),
    weakPartnerPenalty: boundedNumber(settings?.weakPartnerPenalty, defaults.weakPartnerPenalty, 0, 1),
    simulations: Math.round(boundedNumber(settings?.simulations, defaults.simulations, 100, 20_000)),
    winningScoreWeights: resolvedWeights,
  };
};

export const resolveSuper8PredictorSettingsByFormat = (
  settings?: Super8PredictorSettings | Super8PredictorSettingsByFormat | null,
): Super8PredictorSettingsByFormat => {
  const legacy = settings && 'rotating' in settings ? undefined : settings;
  const formatted = settings && 'rotating' in settings ? settings : undefined;
  return {
    rotating: resolveSuper8PredictorSettings(formatted?.rotating || legacy),
    fixed: resolveSuper8PredictorSettings(formatted?.fixed || legacy),
  };
};

export const resolveSharedSuper8PredictorSettings = (
  settings?: Super8PredictorSettings | Super8PredictorSettingsByFormat | null,
): Super8PredictorSettings => {
  if (settings && 'rotating' in settings) {
    return resolveSuper8PredictorSettings({ ...settings.rotating, weakPartnerPenalty: settings.rotating.weakPartnerPenalty ?? settings.fixed?.weakPartnerPenalty });
  }
  return resolveSuper8PredictorSettings(settings);
};
