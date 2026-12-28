import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // `prisma generate` does not connect to the database, so it must not fail when
    // DATABASE_URL is missing (e.g. during `npm install` in CI). Real commands
    // like migrate will fail with a clear connection error if this placeholder is used.
    url: process.env.DATABASE_URL ?? "postgresql://missing:missing@localhost:5432/missing",
  },
});
