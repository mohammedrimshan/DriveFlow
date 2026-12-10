
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",

    globals: false,

    setupFiles: [
      "./tests/setup/test-env.ts",
    ],

    include: [
      "tests/**/*.test.ts",
      "tests/**/*.spec.ts",
    ],

    exclude: [
      "node_modules/**",
      "dist/**",
      "coverage/**",
    ],

    clearMocks: true,
    restoreMocks: true,

    // Prevent test files from interfering
    // with the shared test database.

    fileParallelism: false,

    sequence: {
      concurrent: false,
    },

    testTimeout: 10000,
    hookTimeout: 15000,

    coverage: {
      provider: "v8",

      reporter: [
        "text",
        "html",
        "json",
      ],

      reportsDirectory: "./coverage",

      include: [
        "src/**/*.ts",
      ],

      exclude: [
        "src/**/*.d.ts",
        "src/server.ts",
      ],
    },
  },
});
