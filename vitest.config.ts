import { generateKeyPairSync } from "node:crypto";
import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Made fresh for each run, so no key is ever kept in the code.
const pushKey = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" });

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      main: "./src/index.ts",
      miniflare: {
        compatibilityDate: "2026-12-15",
        compatibilityFlags: ["nodejs_compat"],
        d1Databases: ["MAIN_DB", "LISTENING_DB"],
        r2Buckets: ["MEDIA"],
        durableObjects: { LIVE_ROOMS: { className: "LiveRoom", useSQLite: true } },
        bindings: {
          BASE_URL: "http://localhost:8787",
          EMAIL_FROM: "", DAILY_CODE_LIMIT: "90", NOTIFICATIONS_PER_RUN: "15", CALENDARS_PER_RUN: "5", GOOGLE_CLIENT_ID: "google-id", GOOGLE_CLIENT_SECRET: "google-secret", GOOGLE_URL: "https://google.test", MICROSOFT_CLIENT_ID: "microsoft-id", MICROSOFT_CLIENT_SECRET: "microsoft-secret", MICROSOFT_URL: "https://microsoft.test", RESEND_API_KEY: "", SONIOX_API_KEY: "a-test-key", AI_URL: "https://ai.test", YOUTUBE_API_KEY: "a-youtube-key", STRIPE_SECRET_KEY: "sk_test_pretend", STRIPE_URL: "https://stripe.test", PUSH_KEY: JSON.stringify(pushKey),
          BETTER_AUTH_SECRET: "a-test-secret-that-is-long-enough-to-use", ADMIN_EMAILS: "Owner@example.com",
          MAIN_MIGRATIONS: await readD1Migrations(path.join(import.meta.dirname, "migrations/main")),
          LISTENING_MIGRATIONS: await readD1Migrations(path.join(import.meta.dirname, "migrations/listening")),
        },
      },
    })),
  ],
  test: { include: ["test/**/*.test.ts"], setupFiles: ["./test/setup.ts"] },
});
