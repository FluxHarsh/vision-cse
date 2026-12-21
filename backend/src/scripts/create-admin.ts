/**
 * Creates (or promotes) an admin or developer account, by email.
 *
 *   npm run admin:create -- someone@example.com            -> ADMIN
 *   npm run admin:create -- someone@example.com DEVELOPER
 *
 * The row is created WITHOUT a Google id. On that person's first Google login the account is
 * linked to their Google identity (see auth.service.ts, rule 2). Until then nobody can use it.
 */
import { z } from "zod";
import { Role } from "../generated/prisma/enums.js";
import { prisma } from "../lib/prisma.js";
import { normalizeEmail } from "../modules/auth/emailPolicy.js";

const emailSchema = z.email();
const roleSchema = z.enum([Role.ADMIN, Role.DEVELOPER]);

async function main(): Promise<void> {
  const [rawEmail, rawRole = Role.ADMIN] = process.argv.slice(2);
  const email = emailSchema.safeParse(rawEmail);
  const role = roleSchema.safeParse(rawRole);
  if (!email.success || !role.success) {
    console.error("Usage: npm run admin:create -- <email> [ADMIN|DEVELOPER]");
    process.exitCode = 1;
    return;
  }

  const normalized = normalizeEmail(email.data);
  const user = await prisma.user.upsert({
    where: { email: normalized },
    update: { role: role.data, isActive: true },
    create: { email: normalized, role: role.data },
  });
  console.log(`${user.email} is now ${user.role} (${user.googleSub ? "already linked to Google" : "will link on first Google login"}).`);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
