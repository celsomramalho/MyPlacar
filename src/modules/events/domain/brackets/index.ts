export {
  parseMatchSets,
  parseScoresFromMatch,
  isSetScoreComplete,
  hasMatchScoreActivity,
  getMatchFinishButtonLabel,
  type MatchSetCompletionRules,
} from './engine/matchScoreEngine';
export {
  createManualMatch,
  formatMatchDisplayString,
  formatMatchNumber,
  generateRoundRobinPairs,
  generateSystemMatchesForCategory,
  getNextMatchNumber,
  getPairDisplayName,
  getPairFormattedWithCode,
  getPhaseLabel,
  pairsSharePlayer,
} from './engine/bracketGenerator';
export {
  buildTeamCode,
  createTournamentPair,
  getNextBracketOrder,
  getNextTeamNumber,
  getParticipantKey,
  isCategoryMixed,
  pairHasSameParticipants,
  validateCategoryGenders,
} from './engine/teamFormationEngine';
export {
  calculateBracketStandings,
  calculateSuper8FixedTeamStandings,
  updatePlayoffProgression,
  type Super8FixedTeamStandingsOptions,
  type TeamStanding,
} from './engine/bracketProgressionEngine';
export {
  buildPairsById,
  filterEntriesByParticipantSearch,
  filterPairsBySearch,
  filterMatchesBySearch,
  findPairForEntry,
  getActiveCategoryPairs,
  getCategoryEntries,
  getCategoryMatches,
  getCategoryPairs,
  getCategoryStatus,
  getMatchDateKey,
  sortMatchesByDateDesc,
  type CategoryStatusCode,
  type CategoryStatusInfo,
} from './engine/categoryViewEngine';
export { useCategoryBoard } from './hooks/useCategoryBoard';
export { useTeamFormationActions } from './hooks/useTeamFormationActions';
export { useMatchAdminActions } from './hooks/useMatchAdminActions';
export type {
  BracketNumber,
  CategoryMatchFilterOptions,
  CategoryPairFilterOptions,
  CreateTournamentPairInput,
} from './types';

