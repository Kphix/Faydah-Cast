import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const OWNER = "owner@example.com";

/** Runs the whole app on this computer with empty databases that are thrown away afterwards. */
export async function startServer(port, vars = {}) {
  const url = `http://localhost:${port}`;
  const folder = mkdtempSync(join(tmpdir(), "faydah-"));
  const envFile = join(folder, "vars");
  const settings = { BASE_URL: url, BETTER_AUTH_SECRET: crypto.randomUUID() + crypto.randomUUID(), ADMIN_EMAILS: OWNER, RESEND_API_KEY: "", ...vars };
  writeFileSync(envFile, Object.entries(settings).map(([key, value]) => `${key}=${value}`).join("\n"));
  for (const db of ["MAIN_DB", "LISTENING_DB"]) {
    execFileSync("npx", ["wrangler", "d1", "migrations", "apply", db, "--local", "--persist-to", folder], { stdio: "pipe" });
  }

  const child = spawn("npx", ["wrangler", "dev", "--local", "--port", String(port), "--persist-to", folder, "--env-file", envFile, "--test-scheduled", "--show-interactive-dev-session=false"], { detached: true });
  let log = "";
  const codes = new Map();
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (data) => {
      log += data;
      for (const [, email, code] of String(data).matchAll(/\[sign-in code\] (\S+) (\d{6})/g)) codes.set(email, code);
    });
  }
  const until = async (check, what) => {
    for (let i = 0; i < 300; i++) {
      const value = await check();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`Timed out waiting for ${what}.\n${log.slice(-3000)}`);
  };
  const stop = () => {
    try { process.kill(-child.pid); } catch { /* It has already stopped. */ }
    rmSync(folder, { recursive: true, force: true });
  };
  try {
    await until(() => fetch(`${url}/api/home`).then((r) => r.ok, () => false), "the app to start");
  } catch (error) {
    stop();
    throw error;
  }
  return {
    url, folder, stop,
    log: () => log,
    /** Reads the newest code for an email, then forgets it so the next call waits for a new one. */
    async code(email) {
      const code = await until(() => codes.get(email), `a code for ${email}`);
      codes.delete(email);
      return code;
    },
  };
}
