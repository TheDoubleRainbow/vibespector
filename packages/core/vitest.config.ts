import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // skott walks and parses a whole fixture per case. The default 5s is fine
    // on a warm machine and marginal on a cold CI runner.
    testTimeout: 60_000,
  },
});
