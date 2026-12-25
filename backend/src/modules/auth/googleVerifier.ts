import { errors, jwtVerify, type JWTVerifyGetKey } from "jose";
import { AppError } from "../../lib/errors.js";

/** The verified facts we take from a Google ID token. */
export interface GoogleIdentity {
  /** Google's permanent, unique account id. This is the user's real identity key. */
  sub: string;
  email: string;
  name: string | null;
  /** The Google Workspace domain the account belongs to (e.g. stu.manit.ac.in), if any. */
  hd: string | null;
}

export type GoogleVerifier = (credential: string) => Promise<GoogleIdentity>;

const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

const INVALID = (cause?: unknown): AppError =>
  new AppError(401, "INVALID_CREDENTIAL", "Google sign-in could not be verified.", undefined, cause);

/**
 * Builds a function that checks a Google ID token.
 * `keySource` supplies Google's public signing keys. In production it fetches them from
 * Google; in tests we pass keys we generated ourselves, so no network or Google account is needed.
 *
 * jwtVerify checks: signature, expiry, issuer, audience (must be OUR client id) and the algorithm
 * (only RS256, so an attacker cannot pick a weaker one). We then check the claims it does not.
 */
export function createGoogleVerifier(options: {
  clientId: string;
  keySource: JWTVerifyGetKey;
}): GoogleVerifier {
  return async (credential) => {
    let payload;
    try {
      ({ payload } = await jwtVerify(credential, options.keySource, {
        issuer: GOOGLE_ISSUERS,
        audience: options.clientId,
        algorithms: ["RS256"],
        clockTolerance: 5,
      }));
    } catch (error) {
      // jose throws its own error classes (JOSEError) for every problem with the TOKEN itself:
      // bad signature, expired, wrong audience, unknown key id... Those are the user's problem (401).
      // Anything else (e.g. a plain TypeError "fetch failed", or a JWKS timeout) means we could not
      // reach Google's key server. That is OUR problem, not the user's, so we answer 503.
      if (error instanceof errors.JOSEError && !(error instanceof errors.JWKSTimeout)) {
        throw INVALID(error);
      }
      throw new AppError(503, "AUTH_PROVIDER_UNAVAILABLE", "Google sign-in is temporarily unavailable.", undefined, error);
    }

    const { sub, email, name, hd } = payload;
    // Google sends a boolean; some older tokens send the string "true". Anything else is unverified.
    const emailVerified = payload["email_verified"] === true || payload["email_verified"] === "true";

    if (typeof sub !== "string" || sub.length === 0) throw INVALID("missing sub");
    if (typeof email !== "string" || email.length === 0) throw INVALID("missing email");
    if (!emailVerified) throw INVALID("email not verified");

    return {
      sub,
      email,
      name: typeof name === "string" && name.length > 0 ? name : null,
      hd: typeof hd === "string" && hd.length > 0 ? hd : null,
    };
  };
}
