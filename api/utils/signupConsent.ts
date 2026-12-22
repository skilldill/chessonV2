export const SIGNUP_CONSENT_VERSION = '2026-12-23';

export type SignupConsent = {
  acceptedAt: Date;
  version: string;
  language: 'ru' | 'en';
};

export function recordSignupConsent(input: unknown): SignupConsent | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const { accepted, version, language } = input as Record<string, unknown>;
  if (accepted !== true || version !== SIGNUP_CONSENT_VERSION) return null;
  if (language !== 'ru' && language !== 'en') return null;

  return { acceptedAt: new Date(), version, language };
}
