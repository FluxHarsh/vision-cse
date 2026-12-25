import { PrismaPg } from "@prisma/adapter-pg";
import { env } from "../config/env.js";
import { PrismaClient } from "../generated/prisma/client.js";

// Prisma 7 talks to Postgres through a "driver adapter": a pg connection pool that WE configure.
const adapter = new PrismaPg({
  connectionString: env.DATABASE_URL,
  max: env.DB_POOL_MAX, // when all connections are busy, further queries wait in line
  connectionTimeoutMillis: 5_000, // ...but a query waits at most 5s for a free connection, then errors
  idleTimeoutMillis: 30_000, // close connections that sit unused
});

// ONE client for the whole process. Creating a client per request would create a pool per request.
export const prisma = new PrismaClient({ adapter });
