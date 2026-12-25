import { describe, expect, it } from 'vitest';
import { normalizeEmail, DUMMY_HASH } from '../../server/utils/users';
import { createPasswordHasher } from '../support/password-hasher';

describe('normalizeEmail', () => {
  it('trims whitespace and converts to lowercase', () => {
    expect(normalizeEmail('  Bob@Example.com  ')).toBe('bob@example.com');
    expect(normalizeEmail('alice@DOMAIN.CO.UK')).toBe('alice@domain.co.uk');
  });

  it('verifies against dummy hash safely and returns false', async () => {
    const hasher = await createPasswordHasher();

    // Assert that verifying against DUMMY_HASH doesn't throw and returns false
    const match = await hasher.verify(DUMMY_HASH, 'anyPassword');
    expect(match).toBe(false);
  });
});
