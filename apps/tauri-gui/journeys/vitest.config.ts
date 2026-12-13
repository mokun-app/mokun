import { defineConfig } from "vitest/config";

// Journeys are slow and real (runtime process, browser): their own config, never part of `npm test`.
export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ["specs/**/*.journey.ts"],
    globalSetup: ["./fixtures/global-setup.ts"],
    testTimeout: 60_000,
    hookTimeout: 90_000,
    fileParallelism: false,
    pool: "forks",
    reporters: ["verbose"]
  }
});
