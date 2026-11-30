import * as crypto from 'crypto';

export function createSixDigitCode() {
  const plainCode = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
  const codeHash = hashVerificationCode(plainCode);
  return { plainCode, codeHash };
}

export function hashVerificationCode(plainCode: string): string {
  return crypto.createHash('sha256').update(plainCode.trim()).digest('hex');
}