import { brand } from "../brand/brand";
import type { Bindings } from "./env";

async function send(env: Bindings, to: string, subject: string, body: string): Promise<boolean> {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, text: body }),
  });
  if (!response.ok) console.error(`Resend refused an email: ${response.status} ${await response.text()}`);
  return response.ok;
}

/** Sends a sign-in code. Without a Resend key (local use only) the code is printed in the terminal. */
export async function sendCode(env: Bindings, email: string, code: string): Promise<void> {
  if (!env.RESEND_API_KEY) {
    if (isLocal(env)) console.log(`[sign-in code] ${email} ${code}`);
    else console.error("No email was sent: RESEND_API_KEY is not set.");
    return;
  }
  await send(env, email, `${code} is your ${brand.name} code`,
    `Your ${brand.name} sign-in code is ${code}\n\nIt works for five minutes. If you did not ask for it, you can ignore this email.`);
}

/** Sends a reminder the listener set. Returns whether it went. */
export async function sendReminder(env: Bindings, email: string, title: string, link: string): Promise<boolean> {
  if (!env.RESEND_API_KEY) {
    if (!isLocal(env)) console.error("No reminder was sent: RESEND_API_KEY is not set.");
    else console.log(`[reminder] ${email} ${title}`);
    return isLocal(env);
  }
  return send(env, email, `Reminder: ${title}`,
    `You asked us to remind you to listen to "${title}".\n\n${link}\n\nYou set this reminder in ${brand.name}. We only send it once.`);
}

/** Says that a question was answered. The answer itself stays in the app, where only they can read it. */
export async function sendReplyNotice(env: Bindings, email: string, link: string): Promise<void> {
  if (env.RESEND_API_KEY) await send(env, email, "You have a reply", `Your question in ${brand.name} has a reply.\n\n${link}`);
  else if (isLocal(env)) console.log(`[reply] ${email}`);
  else console.error("No reply notice was sent: RESEND_API_KEY is not set.");
}

export function isLocal(env: Bindings): boolean {
  return new URL(env.BASE_URL).hostname === "localhost";
}
