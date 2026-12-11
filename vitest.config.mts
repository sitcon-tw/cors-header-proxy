import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      // Vitest 5 imports node:inspector on startup.
      miniflare: { compatibilityFlags: ["enable_nodejs_inspector_module"] },
    }),
  ],
});
