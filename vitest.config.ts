import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      main: "./src/index.ts",
      miniflare: {
        compatibilityDate: "2026-12-15",
        compatibilityFlags: ["nodejs_compat"],
        d1Databases: ["MAIN_DB", "LISTENING_DB"],
        r2Buckets: ["MEDIA"],
        bindings: {
          APP_NAME: "Listen", BUSINESS_NAME: "", CONTACT_EMAIL: "", BASE_URL: "http://localhost:8787",
          EMAIL_FROM: "", DAILY_CODE_LIMIT: "90", RESEND_API_KEY: "",
          BETTER_AUTH_SECRET: "a-test-secret-that-is-long-enough-to-use", ADMIN_EMAILS: "Owner@example.com",
          MAIN_MIGRATIONS: await readD1Migrations(path.join(import.meta.dirname, "migrations/main")),
          LISTENING_MIGRATIONS: await readD1Migrations(path.join(import.meta.dirname, "migrations/listening")),
        },
      },
    })),
  ],
  test: { include: ["test/**/*.test.ts"], setupFiles: ["./test/setup.ts"] },
});
