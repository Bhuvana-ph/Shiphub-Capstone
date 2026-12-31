import { randomBytes, scrypt as scryptCallback, scryptSync, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const COST = 16384;
const BLOCK_SIZE = 8;
const PARALLELIZATION = 1;
const KEY_BYTES = 64;
const OPTIONS = { N: COST, r: BLOCK_SIZE, p: PARALLELIZATION, maxmem: 64 * 1024 * 1024 };
const dummySalt = Buffer.alloc(16, 0x5a);
const DUMMY_PASSWORD_HASH = `$scrypt$${COST}$${BLOCK_SIZE}$${PARALLELIZATION}$${dummySalt.toString('hex')}$${scryptSync('not-a-real-password', dummySalt, KEY_BYTES, OPTIONS).toString('hex')}`;

export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 10 || password.length > 1024) {
    throw new TypeError('Password must be between 10 and 1024 characters');
  }
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, KEY_BYTES, OPTIONS);
  return `$scrypt$${COST}$${BLOCK_SIZE}$${PARALLELIZATION}$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password, encodedHash) {
  if (typeof password !== 'string' || password.length > 1024 || typeof encodedHash !== 'string') return false;
  const parts = encodedHash.split('$');
  if (parts.length !== 7 || parts[1] !== 'scrypt' || Number(parts[2]) !== COST || Number(parts[3]) !== BLOCK_SIZE || Number(parts[4]) !== PARALLELIZATION) {
    return false;
  }
  const salt = Buffer.from(parts[5], 'hex');
  const expected = Buffer.from(parts[6], 'hex');
  if (salt.length !== 16 || expected.length !== KEY_BYTES) return false;
  const actual = await scrypt(password, salt, KEY_BYTES, OPTIONS);
  return timingSafeEqual(actual, expected);
}

export { DUMMY_PASSWORD_HASH };
