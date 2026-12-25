import { createLocalJWKSet, errors, exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { AppError } from "../../lib/errors.js";
import { createGoogleVerifier, type GoogleVerifier } from "./googleVerifier.js";

const CLIENT_ID = "our-client-id.apps.googleusercontent.com";
const ISSUER = "https://accounts.google.com";

type Claims = Record<string, unknown>;
type PrivateKey = Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];

let verify: GoogleVerifier;
let signingKey: PrivateKey;
let otherKey: PrivateKey;

/** Signs a token the way Google would, with overridable claims and options. */
async function makeToken(
  claims: Claims = {},
  options: { key?: PrivateKey; alg?: string; issuer?: string; audience?: string; expiresIn?: string } = {},
): Promise<string> {
  return new SignJWT({
    email: "25112011260@stu.manit.ac.in",
    email_verified: true,
    name: "Test Student",
    hd: "stu.manit.ac.in",
    ...claims,
  })
    .setProtectedHeader({ alg: options.alg ?? "RS256", kid: "test-key" })
    .setSubject("google-sub-123")
    .setIssuer(options.issuer ?? ISSUER)
    .setAudience(options.audience ?? CLIENT_ID)
    .setIssuedAt()
    .setExpirationTime(options.expiresIn ?? "1h")
    .sign(options.key ?? signingKey);
}

async function expectRejected(token: string, code = "INVALID_CREDENTIAL") {
  const error = await verify(token).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(AppError);
  expect(error).toMatchObject({ status: code === "INVALID_CREDENTIAL" ? 401 : 503, code });
}

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  signingKey = pair.privateKey;
  otherKey = (await generateKeyPair("RS256")).privateKey;
  const jwk: JWK = { ...(await exportJWK(pair.publicKey)), kid: "test-key", alg: "RS256", use: "sig" };
  verify = createGoogleVerifier({ clientId: CLIENT_ID, keySource: createLocalJWKSet({ keys: [jwk] }) });
});

describe("createGoogleVerifier", () => {
  it("accepts a valid token and returns the identity", async () => {
    await expect(verify(await makeToken())).resolves.toEqual({
      sub: "google-sub-123",
      email: "25112011260@stu.manit.ac.in",
      name: "Test Student",
      hd: "stu.manit.ac.in",
    });
  });

  it("accepts the alternative issuer spelling Google also uses", async () => {
    await expect(verify(await makeToken({}, { issuer: "accounts.google.com" }))).resolves.toBeTruthy();
  });

  it("returns null name/hd when Google does not send them", async () => {
    const identity = await verify(await makeToken({ name: undefined, hd: undefined }));
    expect(identity.name).toBeNull();
    expect(identity.hd).toBeNull();
  });

  it("rejects a token meant for a different app (wrong audience)", async () => {
    await expectRejected(await makeToken({}, { audience: "someone-elses-client-id" }));
  });

  it("rejects a token from the wrong issuer", async () => {
    await expectRejected(await makeToken({}, { issuer: "https://evil.example.com" }));
  });

  it("rejects an expired token", async () => {
    await expectRejected(await makeToken({}, { expiresIn: "-1h" }));
  });

  it("rejects a token signed by a key Google does not publish (forgery)", async () => {
    await expectRejected(await makeToken({}, { key: otherKey }));
  });

  it("rejects an unverified email", async () => {
    await expectRejected(await makeToken({ email_verified: false }));
    await expectRejected(await makeToken({ email_verified: undefined }));
  });

  it("rejects a token with no email", async () => {
    await expectRejected(await makeToken({ email: undefined }));
  });

  it("rejects an HS256 token (algorithm-confusion attack)", async () => {
    const secret = new TextEncoder().encode("a-shared-secret-that-is-long-enough-123456");
    const forged = await new SignJWT({ email: "x@stu.manit.ac.in", email_verified: true })
      .setProtectedHeader({ alg: "HS256", kid: "test-key" })
      .setSubject("s")
      .setIssuer(ISSUER)
      .setAudience(CLIENT_ID)
      .setExpirationTime("1h")
      .sign(secret);
    await expectRejected(forged);
  });

  it("rejects garbage that is not a JWT at all", async () => {
    await expectRejected("not-a-jwt");
    await expectRejected("a.b.c");
  });

  it("answers 503 (our problem), not 401 (the user's), when Google's keys cannot be fetched", async () => {
    const networkDown = createGoogleVerifier({
      clientId: CLIENT_ID,
      keySource: () => Promise.reject(new TypeError("fetch failed")),
    });
    await expect(networkDown(await makeToken())).rejects.toMatchObject({ status: 503, code: "AUTH_PROVIDER_UNAVAILABLE" });

    const timedOut = createGoogleVerifier({
      clientId: CLIENT_ID,
      keySource: () => Promise.reject(new errors.JWKSTimeout()),
    });
    await expect(timedOut(await makeToken())).rejects.toMatchObject({ status: 503, code: "AUTH_PROVIDER_UNAVAILABLE" });
  });

  it("answers 401 when the token names a key id Google does not publish", async () => {
    const wrongKid = await new SignJWT({ email: "x@stu.manit.ac.in", email_verified: true })
      .setProtectedHeader({ alg: "RS256", kid: "unknown-key" })
      .setSubject("s")
      .setIssuer(ISSUER)
      .setAudience(CLIENT_ID)
      .setExpirationTime("1h")
      .sign(signingKey);
    await expectRejected(wrongKid);
  });
});
