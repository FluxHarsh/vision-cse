import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../lib/prisma.js";
import { resetDatabase } from "../../test/db.js";
import { createSession, findValidSession, hashToken, revokeSession, sessionTtlMs } from "./session.service.js";

let userId: string;

beforeEach(async () => {
  await resetDatabase();
  userId = (await prisma.user.create({ data: { email: "a@stu.manit.ac.in", role: "STUDENT" } })).id;
});

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

describe("sessions", () => {
  it("creates a session and finds it by the raw token", async () => {
    const { token } = await createSession(userId, "Mozilla/5.0");
    const found = await findValidSession(token);
    expect(found?.user).toMatchObject({ id: userId, email: "a@stu.manit.ac.in", role: "STUDENT" });
  });

  it("stores only a hash of the token, never the token itself", async () => {
    const { token } = await createSession(userId, undefined);
    const row = await prisma.session.findFirstOrThrow();
    expect(row.tokenHash).toBe(hashToken(token));
    expect(row.tokenHash).not.toBe(token);
    expect(JSON.stringify(row)).not.toContain(token);
  });

  it("generates unpredictable, unique tokens", async () => {
    const a = await createSession(userId, undefined);
    const b = await createSession(userId, undefined);
    expect(a.token).not.toBe(b.token);
    expect(a.token.length).toBeGreaterThanOrEqual(43); // 32 random bytes in base64url
  });

  it("rejects an unknown token", async () => {
    expect(await findValidSession("definitely-not-a-real-token")).toBeNull();
  });

  it("rejects a revoked session, and revoking twice is harmless", async () => {
    const { token } = await createSession(userId, undefined);
    await revokeSession(token);
    await revokeSession(token);
    expect(await findValidSession(token)).toBeNull();
    await expect(revokeSession("unknown-token")).resolves.toBeUndefined();
  });

  it("rejects an expired session", async () => {
    const { token } = await createSession(userId, undefined);
    await prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await findValidSession(token)).toBeNull();
  });

  it("rejects the session at once when the user is deactivated", async () => {
    const { token } = await createSession(userId, undefined);
    await prisma.user.update({ where: { id: userId }, data: { isActive: false } });
    expect(await findValidSession(token)).toBeNull();
  });

  it("reflects a role change on the very next lookup", async () => {
    const { token } = await createSession(userId, undefined);
    await prisma.user.update({ where: { id: userId }, data: { role: "ADMIN" } });
    expect((await findValidSession(token))?.user.role).toBe("ADMIN");
  });

  it("extends an active session (sliding expiry), but not more than once per 10 minutes", async () => {
    const { token } = await createSession(userId, undefined);
    const stale = new Date(Date.now() - 30 * MINUTE);
    await prisma.session.updateMany({ data: { lastUsedAt: stale, expiresAt: new Date(Date.now() + DAY) } });

    await findValidSession(token);
    const extended = await prisma.session.findFirstOrThrow();
    expect(extended.lastUsedAt.getTime()).toBeGreaterThan(stale.getTime());
    expect(extended.expiresAt.getTime()).toBeGreaterThan(Date.now() + sessionTtlMs() - MINUTE);

    await findValidSession(token); // immediately again: throttled, no new write
    const again = await prisma.session.findFirstOrThrow();
    expect(again.lastUsedAt.getTime()).toBe(extended.lastUsedAt.getTime());
  });

  it("rejects a session older than the 30-day absolute limit, however active", async () => {
    const { token } = await createSession(userId, undefined);
    await prisma.session.updateMany({
      data: { createdAt: new Date(Date.now() - 31 * DAY), expiresAt: new Date(Date.now() + DAY) },
    });
    expect(await findValidSession(token)).toBeNull();
  });

  it("deleting a user deletes their sessions (cascade)", async () => {
    await createSession(userId, undefined);
    await prisma.user.delete({ where: { id: userId } });
    expect(await prisma.session.count()).toBe(0);
  });
});
