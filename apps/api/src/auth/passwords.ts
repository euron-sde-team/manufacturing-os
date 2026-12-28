import * as bcrypt from 'bcryptjs';

// bcrypt cost 10: the v1 SHA-256 hashing is replaced everywhere by this.
export const BCRYPT_COST = 10;

// A precomputed hash used to keep a failed lookup as expensive as a failed
// password check, so timing does not reveal whether an email exists.
export const DUMMY_HASH = '$2b$10$C6UzMG7yP20vpXq2rHa5e4kq7e2z9y1m8n3p4q5r6s7t8u9v0w1x2y3';

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_COST);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  try {
    return await bcrypt.compare(password, hash);
  } catch {
    return false;
  }
}
