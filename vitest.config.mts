import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Same "@/..." import alias as tsconfig.json.
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    // Only server-side logic is unit-tested, so no browser environment is needed.
    environment: "node",
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
    // Vitest 5 keeps transformed modules on disk. With many workers filling that cache at once, whole
    // runs failed with "Cannot read properties of undefined (reading 'config')" (docs/DECISIONS.md,
    // Part B). Our suite takes about 9 seconds without it, so the cache is not worth the flakiness.
    fsModuleCache: false,
  },
});
