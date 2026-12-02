import { codeForStep, decodeBase32, stepForTimestamp } from "../services/totp";

/** Il codice a sei cifre valido in `timestampMs`: serve solo ai test, il server non genera codici. */
export const generateTotpCode = (secretBase32: string, timestampMs = Date.now()): string =>
    codeForStep(decodeBase32(secretBase32), stepForTimestamp(timestampMs));
