import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";
import { loadEnv } from "vite";

// Surface .env variables to integration tests via process.env (used by the live
// Supabase RLS assertions in src/__tests__/integration/). Pure unit tests are
// unaffected. Uses Vite's loader so no dotenv dependency is required.
const envVars = loadEnv("test", process.cwd(), "");

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    environment: "node",
    env: { ...envVars },
  },
});
