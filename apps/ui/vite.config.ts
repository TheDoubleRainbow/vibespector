import { svelte } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tailwindcss(), svelte()],
  build: {
    // Everything ends up inside an npm package, so the budget in PLAN §7 is a
    // hard constraint rather than an aspiration. Warn early enough to react.
    chunkSizeWarningLimit: 700,
  },
  server: {
    // `pnpm dev` in this package talks to a `vibespector serve` on the default
    // port, so the UI can be iterated on against a real snapshot.
    proxy: {
      "/api": "http://127.0.0.1:7717",
    },
  },
});
