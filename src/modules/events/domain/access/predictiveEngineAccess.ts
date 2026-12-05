import type { PlanType } from '@modules/auth/types';
import { isPrimaryAdminEmail } from '../../services/eventAdminAccess';

export interface Super8PredictiveAccessInput {
  userEmail?: string | null;
  planType?: PlanType | string | null;
  hasCategoryParticipation: boolean;
}

/**
 * Regra de acesso ao motor preditivo do Super 8 no lado do atleta:
 * - Somente contas Premium têm acesso;
 * - O administrador principal (celsomramalho@gmail.com), sendo Premium,
 *   acessa todas as categorias, mesmo sem inscrição e independente do gênero;
 * - Demais usuários Premium acessam apenas nas categorias em que estão inscritos.
 */
export function canAccessSuper8PredictiveEngine({
  userEmail,
  planType,
  hasCategoryParticipation,
}: Super8PredictiveAccessInput): boolean {
  if (planType !== 'premium') return false;
  return isPrimaryAdminEmail(userEmail) || hasCategoryParticipation;
}
