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
  /** Drafts titles, summaries and descriptions, from platform.claude.com. Without it, the owner writes their own. */
  ANTHROPIC_API_KEY?: string;
  /** Checks hashtags against YouTube's recent videos. Without it, they come with no numbers. */
  YOUTUBE_API_KEY?: string;
  /** Only for tests, which use stand-ins for these services. */
  SONIOX_URL?: string;
  ANTHROPIC_URL?: string;
  YOUTUBE_URL?: string;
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
  isAdmin: boolean;
  /** True once they have seen the listening notice and finished signing up. */
  ready: boolean;
}

export type AppEnv = { Bindings: Bindings; Variables: { listener: Listener | null } };
export type AppContext = Context<AppEnv>;
