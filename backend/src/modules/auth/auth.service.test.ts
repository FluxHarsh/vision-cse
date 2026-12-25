import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../lib/prisma.js";
import { resetDatabase } from "../../test/db.js";
import { loginWithGoogle } from "./auth.service.js";
import type { GoogleIdentity } from "./googleVerifier.js";

const DOMAIN = "stu.manit.ac.in";

function identity(overrides: Partial<GoogleIdentity> = {}): GoogleIdentity {
  return { sub: "sub-1", email: "25112011260@stu.manit.ac.in", name: "Student One", hd: DOMAIN, ...overrides };
}

beforeEach(resetDatabase);

describe("loginWithGoogle", () => {
  it("creates a STUDENT on first login with the scholar number derived from the email", async () => {
    const user = await loginWithGoogle(identity(), DOMAIN);
    expect(user).toMatchObject({
      googleSub: "sub-1",
      email: "25112011260@stu.manit.ac.in",
      scholarNumber: "25112011260",
      role: "STUDENT",
      isActive: true,
    });
    expect(user.lastLoginAt).not.toBeNull();
  });

  it("logs in the same person again without creating a second row", async () => {
    await loginWithGoogle(identity(), DOMAIN);
    await loginWithGoogle(identity(), DOMAIN);
    expect(await prisma.user.count()).toBe(1);
  });

  it("stores the email lowercase even if Google sends mixed case", async () => {
    const user = await loginWithGoogle(identity({ email: "25112011260@STU.MANIT.AC.IN" }), DOMAIN);
    expect(user.email).toBe("25112011260@stu.manit.ac.in");
  });

  it("two simultaneous first logins create exactly one user (race)", async () => {
    const results = await Promise.all([loginWithGoogle(identity(), DOMAIN), loginWithGoogle(identity(), DOMAIN)]);
    expect(results[0].id).toBe(results[1].id);
    expect(await prisma.user.count()).toBe(1);
  });

  it("refuses a non-student email that has no pre-created row", async () => {
    await expect(
      loginWithGoogle(identity({ email: "stranger@gmail.com", hd: null }), DOMAIN),
    ).rejects.toMatchObject({ status: 403, code: "ACCOUNT_NOT_ALLOWED" });
    expect(await prisma.user.count()).toBe(0);
  });

  it("refuses a student-domain email when Google's hd claim does not match", async () => {
    await expect(loginWithGoogle(identity({ hd: null }), DOMAIN)).rejects.toMatchObject({ code: "ACCOUNT_NOT_ALLOWED" });
    await expect(loginWithGoogle(identity({ hd: "other.edu" }), DOMAIN)).rejects.toMatchObject({
      code: "ACCOUNT_NOT_ALLOWED",
    });
  });

  it("links a pre-created admin (any email domain) on first Google login", async () => {
    await prisma.user.create({ data: { email: "faculty@gmail.com", role: "ADMIN" } });
    const user = await loginWithGoogle(identity({ sub: "faculty-sub", email: "Faculty@Gmail.com", hd: null }), DOMAIN);
    expect(user).toMatchObject({ email: "faculty@gmail.com", role: "ADMIN", googleSub: "faculty-sub" });
    expect(await prisma.user.count()).toBe(1);
  });

  it("never re-links an email that already belongs to a DIFFERENT Google account", async () => {
    await loginWithGoogle(identity({ sub: "original-owner" }), DOMAIN);
    await expect(loginWithGoogle(identity({ sub: "someone-else" }), DOMAIN)).rejects.toMatchObject({
      code: "ACCOUNT_NOT_ALLOWED",
    });
    const user = await prisma.user.findFirstOrThrow();
    expect(user.googleSub).toBe("original-owner");
  });

  it("refuses a disabled account", async () => {
    await loginWithGoogle(identity(), DOMAIN);
    await prisma.user.updateMany({ data: { isActive: false } });
    await expect(loginWithGoogle(identity(), DOMAIN)).rejects.toMatchObject({ status: 403, code: "ACCOUNT_DISABLED" });
  });

  it("does not let a student-domain login change an existing admin's role", async () => {
    await prisma.user.create({ data: { email: "25112011260@stu.manit.ac.in", role: "ADMIN" } });
    const user = await loginWithGoogle(identity(), DOMAIN);
    expect(user.role).toBe("ADMIN");
  });

  it("the database itself rejects a non-lowercase email (CHECK constraint)", async () => {
    await expect(prisma.user.create({ data: { email: "Upper@Case.com" } })).rejects.toThrow();
  });
});
