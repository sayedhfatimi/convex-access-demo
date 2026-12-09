import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "edge-runtime",
    passWithNoTests: true,
    server: {
      deps: {
        inline: [
          "convex-test",
          "@sayedhfatimi/convex-access",
          "@convex-dev/auth",
          "@convex-dev/rate-limiter",
        ],
      },
    },
    typecheck: { tsconfig: "./tsconfig.json" },
  },
});
