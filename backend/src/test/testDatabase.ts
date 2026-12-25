// Tests run against their OWN database ("arena_test"), never the development one.
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://arena:arena_dev_password@localhost:5433/arena_test";

/** Throws unless the URL points at a database whose name ends in "_test". */
export function assertTestDatabase(url: string): void {
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!name.endsWith("_test")) {
    throw new Error(
      `Refusing to run tests against database "${name}". Test databases must end in "_test" so tests can never wipe real data.`,
    );
  }
}
