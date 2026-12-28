import { createRemoteJWKSet } from "jose";
import { env } from "../../config/env.js";
import { AppError } from "../../lib/errors.js";
import { createGoogleVerifier, type GoogleIdentity, type GoogleVerifier } from "./googleVerifier.js";

const GOOGLE_CERTS_URL = new URL("https://www.googleapis.com/oauth2/v3/certs");

let verifier: GoogleVerifier | undefined;

/**
 * The real verifier used by the app: Google's live public keys + our OAuth client id.
 * Built lazily so the server can start (and be developed) before a client id exists.
 */
export async function verifyGoogleCredential(credential: string): Promise<GoogleIdentity> {
  if (!env.GOOGLE_CLIENT_ID) {
    throw new AppError(503, "GOOGLE_LOGIN_NOT_CONFIGURED", "Google sign-in is not configured on this server.");
  }
  verifier ??= createGoogleVerifier({
    clientId: env.GOOGLE_CLIENT_ID,
    // jose downloads Google's keys, caches them, and re-fetches when it sees an unknown key id.
    keySource: createRemoteJWKSet(GOOGLE_CERTS_URL, { timeoutDuration: 5_000, cooldownDuration: 30_000 }),
  });
  return verifier(credential);
}
