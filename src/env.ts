import type { Context } from "hono";
import type { MyAccess } from "../shared/types";

export interface Secrets {
  BETTER_AUTH_SECRET: string;
  /** Comma-separated emails that can open the admin page. */
  ADMIN_EMAILS: string;
  RESEND_API_KEY?: string;
  /** Signs phone notifications. Made by `npm run push-key`. Without it, reminders go by email. */
  PUSH_KEY?: string;
  /** Turns recordings into words, at soniox.com. Without it, episodes have no captions. */
  SONIOX_API_KEY?: string;
  /** Checks hashtags against YouTube's recent videos. Without it, they come with no numbers. */
  YOUTUBE_API_KEY?: string;
  /** Takes payments, at stripe.com. A key that starts with sk_test_ never moves real money. Without it, nothing is for sale. */
  STRIPE_SECRET_KEY?: string;
  /** Let listeners connect a Google or Outlook calendar. Each needs both of its values. README.md says how to get them. */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  MICROSOFT_CLIENT_ID?: string;
  MICROSOFT_CLIENT_SECRET?: string;
  /** Only for tests, which use stand-ins for these services. */
  SONIOX_URL?: string;
  AI_URL?: string;
  YOUTUBE_URL?: string;
  STRIPE_URL?: string;
  GOOGLE_URL?: string;
  MICROSOFT_URL?: string;
}

/** `ASSETS` serves the app's own pages. The test copy keeps them in R2 instead. */
export type Bindings = Omit<Env, keyof Secrets | "ASSETS"> & Secrets & { ASSETS: { fetch(request: Request): Promise<Response> } };

export interface Listener {
  id: string;
  email: string;
  name: string | null;
  font: string | null;
  /** What the owner gave them without payment, or null. */
  access: MyAccess | null;
  /** The level they pay for, or null. */
  paid: { tier: string; isTrial: boolean } | null;
  /** Payments are open to them, so prices and invitations to upgrade lead somewhere. Never true for the owner, who has everything. */
  canBuy: boolean;
  isAdmin: boolean;
  /** True once they have seen the listening notice and finished signing up. */
  ready: boolean;
  /** When they last typed a sign-in code. */
  signedInAt: number;
}

export type AppEnv = { Bindings: Bindings; Variables: { listener: Listener | null } };
export type AppContext = Context<AppEnv>;
