import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Keep test output readable: the app logs one line per request otherwise.
    env: { LOG_LEVEL: "silent" },
  },
});
