import bcrypt from 'bcryptjs';
import { createHash } from 'node:crypto';

const prehashedPrefix = 'sha256:';
const digest = password => createHash('sha256').update(password).digest('base64');

export async function hashPassword(password) {
  // An imported email can exceed bcrypt's 72-byte input limit.
  if (Buffer.byteLength(password, 'utf8') >= 72) {
    return prehashedPrefix + await bcrypt.hash(digest(password), 10);
  }
  return bcrypt.hash(password, 10);
}

export function verifyPassword(password, hash) {
  if (hash.startsWith(prehashedPrefix)) {
    return bcrypt.compare(digest(password), hash.slice(prehashedPrefix.length));
  }
  return bcrypt.compare(password, hash);
}
