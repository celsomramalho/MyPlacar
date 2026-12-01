export type PlanType = 'free' | 'premium';

export interface UserProfile {
  name: string;
  nickname: string;
  email: string;
  phone: string;
  pin: string;
  gender?: 'M' | 'F';
  isProfileComplete: boolean;
  emailVerified?: boolean;
  qrCodeData?: string;
  isAdmin?: boolean;
  planType?: PlanType;
  premiumUntil?: string;
  referredByPin?: string;
  mercadoPagoAccessToken?: string;
  mercadoPagoRefreshToken?: string;
  mercadoPagoUserId?: string;
  mercadoPagoConnectedAt?: number;
  mercadoPagoTokenExpiresAt?: number;
  createdAt?: number | string | any;
}
