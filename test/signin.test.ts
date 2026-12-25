import { describe, expect, it } from "vitest";
import { call, count, env, finishSignUp, OWNER, requestCode, signIn } from "./helpers";

const signInWith = (email: string, otp: string) => call("/api/auth/sign-in/email-otp", { method: "POST", body: { email, otp } });

describe("sign-in", () => {
  it("signs in with an emailed code, once", async () => {
    const code = await requestCode("ada@example.com");
    expect(code).toMatch(/^\d{6}$/);
    const first = await signInWith("ada@example.com", code);
    expect(first.status).toBe(200);
    const cookie = first.headers.get("set-cookie")!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect((await signInWith("ada@example.com", code)).status).toBeGreaterThanOrEqual(400);
  });

  it("does not store the code itself", async () => {
    const code = await requestCode("ada@example.com");
    const { results } = await env.MAIN_DB.prepare('SELECT * FROM "verification"').all();
    expect(results).toHaveLength(1);
    expect(JSON.stringify(results)).not.toContain(code);
  });

  it("stops accepting a code after three wrong tries", async () => {
    const code = await requestCode("ada@example.com");
    const wrong = code === "111111" ? "222222" : "111111";
    for (let i = 0; i < 3; i++) expect((await signInWith("ada@example.com", wrong)).status).toBeGreaterThanOrEqual(400);
    expect((await signInWith("ada@example.com", code)).status).toBeGreaterThanOrEqual(400);
  });

  it("limits how many codes one email can ask for, whatever address it comes from", async () => {
    for (let i = 0; i < 5; i++) await requestCode("ada@example.com", `203.0.113.${i + 10}`);
    await expect(requestCode("Ada@example.com", "203.0.113.99")).rejects.toThrow("429");
    await expect(requestCode("grace@example.com", "203.0.113.99")).resolves.toMatch(/\d{6}/);
  });

  it("only opens the sign-in routes the app uses", async () => {
    for (const path of ["sign-up/email", "sign-in/email", "email-otp/verify-email", "email-otp/request-password-reset", "update-user", "change-email"]) {
      expect((await call(`/api/auth/${path}`, { method: "POST", body: { email: "ada@example.com", password: "password1234", name: "x" } })).status).toBe(404);
    }
    const reset = await call("/api/auth/email-otp/send-verification-otp", { method: "POST", body: { email: "ada@example.com", type: "forget-password" } });
    expect(reset.status).toBe(400);
  });

  it("refuses changes sent from another website", async () => {
    const cookie = await signIn("ada@example.com");
    for (const origin of ["https://evil.example", "null"]) {
      expect((await call("/api/me", { method: "DELETE", cookie, headers: { origin } })).status).toBe(403);
    }
    expect(await count(env.MAIN_DB, 'SELECT COUNT(*) AS n FROM "user"')).toBe(1);
  });

  it("signs out", async () => {
    const cookie = await signIn("ada@example.com");
    expect((await call("/api/auth/sign-out", { method: "POST", cookie, body: {} })).status).toBe(200);
    expect(await (await call("/api/me", { cookie })).json()).toBeNull();
  });

  it("knows the owner by email", async () => {
    expect(await (await call("/api/me", { cookie: await signIn(OWNER) })).json()).toMatchObject({ isAdmin: true });
    expect(await (await call("/api/me", { cookie: await signIn("ada@example.com") })).json()).toMatchObject({ isAdmin: false });
  });
});

describe("consent", () => {
  it("records exactly what was agreed to, and starts with no as the answer", async () => {
    const cookie = await signIn("ada@example.com", { finish: false });
    expect(await (await call("/api/me", { cookie })).json()).toMatchObject({ ready: false, emailConsent: false, targetingConsent: false });
    await finishSignUp(cookie, { emailConsent: true, targetingConsent: false });
    expect(await (await call("/api/me", { cookie })).json()).toMatchObject({ ready: true, emailConsent: true, targetingConsent: false });
    const { results } = await env.MAIN_DB.prepare("SELECT purpose, given, wording FROM marketing_consents ORDER BY purpose").all();
    expect(results).toEqual([
      { purpose: "email", given: 1, wording: expect.stringContaining("unsubscribe") },
      { purpose: "targeting", given: 0, wording: expect.any(String) },
    ]);
  });

  it("can be withdrawn, and keeps the history", async () => {
    const cookie = await signIn("ada@example.com", { finish: false });
    await finishSignUp(cookie, { emailConsent: true, targetingConsent: true });
    await call("/api/me/consents", { method: "PUT", cookie, body: { purpose: "email", given: false } });
    expect(await (await call("/api/me", { cookie })).json()).toMatchObject({ emailConsent: false, targetingConsent: true });
    expect(await count(env.MAIN_DB, "SELECT COUNT(*) AS n FROM marketing_consents WHERE purpose = 'email'")).toBe(2);
  });
});
