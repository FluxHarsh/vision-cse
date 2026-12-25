import type { Role } from "../../generated/prisma/enums.js";

/** What the rest of the app may know about the logged-in user. */
export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
  scholarNumber: string | null;
  role: Role;
}
