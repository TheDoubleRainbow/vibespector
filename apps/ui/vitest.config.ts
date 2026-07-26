import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // The current tests cover the pure modules only, but the plugin is what
  // compiles runes in `.svelte.ts`, so state modules stay testable without a
  // config change first.
  plugins: [svelte()],
  test: {
    include: ["src/**/*.test.ts"],
  },
});
