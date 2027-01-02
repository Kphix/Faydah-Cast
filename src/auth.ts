import { brand } from "../brand/brand";
import { betterAuth } from "better-auth";
import { emailOTP } from "better-auth/plugins";
import type { MiddlewareHandler } from "hono";
import { sendCode } from "./email";
import type { AppContext, AppEnv, Bindings } from "./env";
import { accessGivenTo, currentTiers, ownerEmails } from "./access";
import { isLiveKey } from "./stripe";
import { DAY_MS, emailAddress, fail, keyedHash } from "./util";

const DAY_SECONDS = DAY_MS / 1000;
const CODES_PER_EMAIL_PER_HOUR = 5;
const CODES_PER_ADDRESS_PER_HOUR = 30;

function createAuth(env: Bindings, waitUntil: (work: Promise<unknown>) => void) {
  return betterAuth({
    appName: brand.name,
    baseURL: env.BASE_URL,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    database: env.MAIN_DB,
    trustedOrigins: [env.BASE_URL],
    session: { expiresIn: 90 * DAY_SECONDS, updateAge: DAY_SECONDS },
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    rateLimit: {
      enabled: true,
      storage: "database",
      // Generous per address, because a family or office can share one. Codes are also limited per email below.
      customRules: {
        "/email-otp/send-verification-otp": { window: 60, max: 10 },
        "/sign-in/email-otp": { window: 60, max: 20 },
      },
    },
    telemetry: { enabled: false },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: 300,
        allowedAttempts: 3,
        storeOTP: "hashed",
        // Sent in the background so the reply takes the same time for every address.
        async sendVerificationOTP({ email, otp }) {
          waitUntil(sendCode(env, email, otp));
        },
      }),
    ],
  });
}

function authFor(c: AppContext) {
  return createAuth(c.env, (work) => c.executionCtx.waitUntil(work));
}

/** Passes a request to the sign-in library. Only the routes mounted in index.ts reach it. */
export function handleAuth(c: AppContext): Promise<Response> {
  return authFor(c).handler(c.req.raw);
}

/** Stops anyone from flooding an inbox, guessing codes at scale, or using up the daily email allowance. */
export const limitCodes: MiddlewareHandler<AppEnv> = async (c, next) => {
  const body = (await c.req.raw.clone().json().catch(() => null)) as { email?: unknown; type?: unknown } | null;
  const email = emailAddress(body?.email);
  if (body?.type !== "sign-in") fail(400, "That request was not understood.");

  const secret = c.env.BETTER_AUTH_SECRET;
  const emailHash = await keyedHash(secret, email);
  const ipHash = await keyedHash(secret, c.req.header("cf-connecting-ip") ?? "unknown");
  const now = Date.now();
  const hourAgo = now - DAY_MS / 24;

  const counts = await c.env.MAIN_DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM code_requests WHERE email_hash = ?1 AND created_at > ?3) AS for_email,
       (SELECT COUNT(*) FROM code_requests WHERE ip_hash = ?2 AND created_at > ?3) AS for_ip,
       (SELECT COUNT(*) FROM code_requests WHERE created_at > ?4) AS today`,
  ).bind(emailHash, ipHash, hourAgo, now - DAY_MS).first<{ for_email: number; for_ip: number; today: number }>();
  if (!counts) throw new Error("Could not count code requests.");

  if (counts.for_email >= CODES_PER_EMAIL_PER_HOUR || counts.for_ip >= CODES_PER_ADDRESS_PER_HOUR) {
    fail(429, "You have asked for several codes. Wait an hour, then try again.");
  }
  if (counts.today >= Number(c.env.DAILY_CODE_LIMIT)) {
    console.error("The daily sign-in code limit was reached. Raise DAILY_CODE_LIMIT if the email plan allows it.");
    fail(503, "We can't send more codes today. Please try again tomorrow.");
  }
  await c.env.MAIN_DB.prepare("INSERT INTO code_requests (email_hash, ip_hash, created_at) VALUES (?, ?, ?)")
    .bind(emailHash, ipHash, now).run();
  await next();
};

/** Works out who is asking, and passes on a renewed sign-in cookie when there is one. */
export const loadListener: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set("listener", null);
  let renewed: string[] = [];
  if (c.req.header("cookie")) {
    const { headers, response } = await authFor(c).api.getSession({ headers: c.req.raw.headers, returnHeaders: true });
    renewed = headers.getSetCookie();
    if (response) {
      const { id, email, emailVerified } = response.user;
      const isAdmin = emailVerified && ownerEmails(c.env).includes(email.toLowerCase());
      const [profile, access, paid, shop] = await Promise.all([
        c.env.MAIN_DB.prepare("SELECT display_name, font FROM profiles WHERE user_id = ?").bind(id).first<{ display_name: string | null; font: string | null }>(),
        emailVerified ? accessGivenTo(c.env.MAIN_DB, email) : null,
        c.env.MAIN_DB.prepare("SELECT t.tier, t.trial FROM paid_tiers t LEFT JOIN json_each(?) level ON level.value = t.tier WHERE t.user_id = ? ORDER BY level.key DESC, t.trial LIMIT 1").bind(currentTiers(), id).first<{ tier: string; trial: number }>(),
        c.env.STRIPE_SECRET_KEY ? c.env.MAIN_DB.prepare("SELECT live, ? IN (SELECT value FROM json_each(testers)) AS tester FROM stripe_setup").bind(email.toLowerCase()).first<{ live: number; tester: number }>() : null,
      ]);
      c.set("listener", {
        id,
        email,
        access,
        paid: paid && { tier: paid.tier, isTrial: paid.trial === 1 },
        // In test mode a made-up card works, so only the owner's testers may use one.
        canBuy: !isAdmin && shop !== null && (shop.live === 1) === isLiveKey(c.env) && (shop.live === 1 ? brand.payments.live : shop.tester === 1),
        name: profile?.display_name ?? null,
        font: profile?.font ?? null,
        isAdmin,
        ready: profile !== null,
        signedInAt: new Date(response.session.createdAt).getTime(),
      });
    }
  }
  await next();
  if (c.res.status === 101) return; // A live class's open line can't carry a cookie. The next request renews it.
  for (const cookie of renewed) c.header("set-cookie", cookie, { append: true });
};

export function signedIn(c: AppContext) {
  return c.get("listener") ?? fail(401, "Sign in to continue.");
}

/** A signed-in listener who has seen the listening notice. Nothing is played or recorded before that. */
export function readyListener(c: AppContext) {
  const listener = signedIn(c);
  if (!listener.ready) fail(403, "Finish signing up to continue.");
  return listener;
}

export const adminOnly: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!signedIn(c).isAdmin) fail(403, "This page is for the owner.");
  await next();
};
