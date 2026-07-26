import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // Every case here spawns a real `python3`, which on a cold machine pays
    // interpreter start-up before it does anything useful.
    testTimeout: 30_000,
  },
});
