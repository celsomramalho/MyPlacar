export const generateEmailVerificationCode = (): string => {
  return Math.floor(100000 + Math.random() * 900000).toString();
};

export const generateUserPin = (): string => {
  return Math.random().toString(36).substring(2, 7).toUpperCase();
};
