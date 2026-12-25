import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { AppConfig } from "../shared/types";
import { handleAuth, limitCodes, loadListener } from "./auth";
import type { AppEnv, Bindings } from "./env";
import { account } from "./routes/account";
import { admin } from "./routes/admin";
import { audio } from "./routes/audio";
import { catalogue } from "./routes/catalogue";
import { listening } from "./routes/listening";
import { nightly } from "./stats";
import { fail } from "./util";

export const app = new Hono<AppEnv>().basePath("/api");

app.use(async (c, next) => {
  // Browsers send Origin with every change, so another website can't act as a signed-in listener.
  if (!["GET", "HEAD"].includes(c.req.method) && c.req.header("origin") !== new URL(c.env.BASE_URL).origin) {
    fail(403, "That request came from another site.");
  }
  await next();
  if (!c.res.headers.has("cache-control")) c.header("cache-control", "private, no-store");
  c.header("x-content-type-options", "nosniff");
});

app.get("/config", (c) => {
  const config: AppConfig = { appName: c.env.APP_NAME, businessName: c.env.BUSINESS_NAME, contactEmail: c.env.CONTACT_EMAIL };
  return c.json(config);
});

// The only sign-in routes that exist. Everything else the library offers stays closed.
app.post("/auth/email-otp/send-verification-otp", limitCodes, handleAuth);
app.post("/auth/sign-in/email-otp", handleAuth);
app.post("/auth/sign-out", handleAuth);

app.use(loadListener);
app.route("/", catalogue);
app.route("/", audio);
app.route("/", account);
app.route("/", listening);
app.route("/admin", admin);

app.notFound((c) => c.json({ message: "That page isn't here." }, 404));
app.onError((error, c) => {
  if (error instanceof HTTPException) return c.json({ message: error.message }, error.status);
  console.error(error);
  return c.json({ message: "Something went wrong on our side. Please try again." }, 500);
});

export default {
  fetch: app.fetch,
  async scheduled(controller, env) {
    await nightly(env, controller.scheduledTime);
  },
} satisfies ExportedHandler<Bindings>;
