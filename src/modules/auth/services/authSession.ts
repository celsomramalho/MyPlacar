const SAVED_EMAIL_KEY = 'MyPlacarSavedEmail';
const SAVED_PIN_KEY = 'MyPlacarSavedPin';
const LEGACY_USER_KEY = 'MyPlacarUser';
const REMEMBER_ME_KEY = 'MyPlacarRememberMe';
const USER_PROFILE_KEY = 'MyPlacarUserProfile';
const LOWER_USER_PROFILE_KEY = 'myPlacarUserProfile';
const PENDING_VERIFY_CODE_KEY = 'MyPlacarPendingVerifyCode';
const PENDING_NAME_KEY = 'MyPlacarPendingName';
const PENDING_PASSWORD_KEY = 'MyPlacarPendingPassword';
const PENDING_REFERRAL_KEY = 'MyPlacarPendingReferral';
const PENDING_REFERRAL_PIN_KEY = 'MyPlacarPendingReferralPin';
const SESSION_LOGIN_METHOD_KEY = 'myPlacarSessionLoginMethod';

export type SessionLoginMethod = 'password' | 'biometric' | 'google';

export const setSessionLoginMethod = (method: SessionLoginMethod) => {
  localStorage.setItem(SESSION_LOGIN_METHOD_KEY, method);
};

export const getSessionLoginMethod = (): SessionLoginMethod | null => {
  const value = localStorage.getItem(SESSION_LOGIN_METHOD_KEY);
  return value === 'password' || value === 'biometric' || value === 'google'
    ? value
    : null;
};

export const getSavedEmail = () => localStorage.getItem(SAVED_EMAIL_KEY) || localStorage.getItem('myPlacarSavedEmail') || localStorage.getItem('myPlacarLastTypedEmail') || '';

export const clearLegacyPinLoginData = () => {
  localStorage.removeItem(SAVED_PIN_KEY);
  localStorage.removeItem('myPlacarSavedPin');
};

export const getPendingVerifyCode = () => localStorage.getItem(PENDING_VERIFY_CODE_KEY) || '';

export const getPendingName = () => localStorage.getItem(PENDING_NAME_KEY) || '';

export const getPendingPassword = () => localStorage.getItem(PENDING_PASSWORD_KEY) || '';

export const saveUrlVerificationCode = (code: string) => {
  localStorage.setItem(PENDING_VERIFY_CODE_KEY, code);
};

export const clearPasswordResetSession = () => {
  localStorage.removeItem(SAVED_EMAIL_KEY);
  clearLegacyPinLoginData();
  localStorage.removeItem(LEGACY_USER_KEY);
  localStorage.removeItem(REMEMBER_ME_KEY);
};

export const savePendingRegistration = (data: {
  code: string;
  name: string;
  email: string;
  password: string;
}) => {
  localStorage.setItem(PENDING_VERIFY_CODE_KEY, data.code);
  localStorage.setItem(PENDING_NAME_KEY, data.name);
  localStorage.setItem(SAVED_EMAIL_KEY, data.email);
  localStorage.setItem(PENDING_PASSWORD_KEY, data.password);
};

export const clearPendingRegistration = () => {
  localStorage.removeItem(PENDING_PASSWORD_KEY);
  localStorage.removeItem(PENDING_REFERRAL_KEY);
  localStorage.removeItem(PENDING_REFERRAL_PIN_KEY);
  localStorage.removeItem(PENDING_VERIFY_CODE_KEY);
  localStorage.removeItem(PENDING_NAME_KEY);
};

export const rememberEmail = (email: string) => {
  localStorage.setItem(SAVED_EMAIL_KEY, email);
  localStorage.setItem('myPlacarSavedEmail', email);
  localStorage.setItem('myPlacarLastTypedEmail', email);
};

export const forgetEmail = () => {
  localStorage.removeItem(SAVED_EMAIL_KEY);
};

export const clearAllAuthSessions = () => {
  localStorage.removeItem(SESSION_LOGIN_METHOD_KEY);
  localStorage.removeItem(SAVED_EMAIL_KEY);
  localStorage.removeItem('myPlacarSavedEmail');
  localStorage.removeItem(SAVED_PIN_KEY);
  localStorage.removeItem('myPlacarSavedPin');
  localStorage.removeItem(LEGACY_USER_KEY);
  localStorage.removeItem(REMEMBER_ME_KEY);
  localStorage.removeItem(USER_PROFILE_KEY);
  localStorage.removeItem(LOWER_USER_PROFILE_KEY);
  localStorage.removeItem(PENDING_VERIFY_CODE_KEY);
  localStorage.removeItem(PENDING_NAME_KEY);
  localStorage.removeItem(PENDING_PASSWORD_KEY);
  localStorage.removeItem(PENDING_REFERRAL_KEY);
  localStorage.removeItem(PENDING_REFERRAL_PIN_KEY);
  localStorage.removeItem('myPlacarPendingReferral');
  localStorage.removeItem('myPlacarPendingReferralPin');
};
