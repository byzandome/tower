import { defineConfig } from "vitest/config";

// Root config shared by every workspace package; packages may extend it.
export default defineConfig({
  test: {
    passWithNoTests: true,
  },
});
