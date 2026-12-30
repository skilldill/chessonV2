import { describe, expect, it } from 'bun:test';
import { recordSignupConsent, SIGNUP_CONSENT_VERSION } from '../utils/signupConsent';
import { User } from '../models/User';
import { SIGNUP_CONSENT_VERSION as desktop } from '../../client/src/constants/privacy';
import { SIGNUP_CONSENT_VERSION as mobile } from '../../mobile/src/constants/privacy';
import { SIGNUP_CONSENT_VERSION as site } from '../../site/src/data/privacy';

describe('signup consent', () => {
  const valid = { accepted: true, version: SIGNUP_CONSENT_VERSION, language: 'ru' };

  it('uses the same document version for both clients, the public pages and the API', () => {
    for (const version of [desktop, mobile, site]) expect(version).toBe(valid.version);
  });

  it('preserves historical English records but only accepts the Russian document for new signups', () => {
    const historical = { language: 'en', version: '2026-12-23', acceptedAt: new Date('2026-12-24') } as const;
    expect(User.hydrate({ signupConsent: historical }).toObject().signupConsent).toEqual(historical);
    expect(recordSignupConsent({ ...historical, accepted: true })).toBeNull();
    expect(recordSignupConsent({ ...valid, language: 'en' })).toBeNull();
  });

  it('requires an explicit choice, the current version and a supported language', () => {
    for (const request of [
      undefined, null, true, [], {}, { ...valid, version: 'old' }, { ...valid, language: 'de' },
      ...[undefined, false, 'true', 'false', 1].map(accepted => ({ ...valid, accepted })),
    ]) expect(recordSignupConsent(request)).toBeNull();
  });

  it('stores the server timestamp and revision without trusting extra client data', () => {
    const start = Date.now();
    const signupConsent = recordSignupConsent({ ...valid, acceptedAt: 0, ip: 'unused' });
    const account = new User({ signupConsent });
    expect(account.signupConsent?.acceptedAt.getTime()).toBeGreaterThanOrEqual(start);
    expect(account.toObject().signupConsent).toEqual({ language: 'ru', version: valid.version, acceptedAt: signupConsent!.acceptedAt });
  });

  it('does not imply consent for existing accounts', () => {
    expect(User.hydrate({ login: 'existing' }).signupConsent).toBeUndefined();
  });
});
