// Authenticator-app codes (TOTP, RFC 6238): 6 digits, 30-second steps, SHA-1
// (the settings every common authenticator app supports).

import { Secret, TOTP } from 'otpauth';

export function newTotpSecret(): string {
  return new Secret({ size: 20 }).base32;
}

function totpFor(secretBase32: string, issuer: string, label: string): TOTP {
  return new TOTP({
    issuer,
    label,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(secretBase32),
  });
}

/** The otpauth:// link an authenticator app understands (can be shown as a QR code). */
export function totpUri(secretBase32: string, issuer: string, label: string): string {
  return totpFor(secretBase32, issuer, label).toString();
}

/** True if the code matches now, or one 30-second step either side (clock drift). */
export function verifyTotp(secretBase32: string, code: string): boolean {
  if (!/^\d{6}$/.test(code)) return false;
  const delta = totpFor(secretBase32, 'x', 'x').validate({ token: code, window: 1 });
  return delta !== null;
}

/** Generate the current code. Used by tests and the create-founder confirmation step. */
export function currentTotp(secretBase32: string, timestamp: number = Date.now()): string {
  return totpFor(secretBase32, 'x', 'x').generate({ timestamp });
}
