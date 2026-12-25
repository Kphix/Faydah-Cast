import { brand } from "../brand/brand";
import type { Bindings } from "./env";

/** Sends a sign-in code. Without a Resend key (local use only) the code is printed in the terminal. */
export async function sendCode(env: Bindings, email: string, code: string): Promise<void> {
  if (!env.RESEND_API_KEY) {
    if (isLocal(env)) console.log(`[sign-in code] ${email} ${code}`);
    else console.error("No email was sent: RESEND_API_KEY is not set.");
    return;
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [email],
      subject: `${code} is your ${brand.name} code`,
      text: `Your ${brand.name} sign-in code is ${code}\n\nIt works for five minutes. If you did not ask for it, you can ignore this email.`,
    }),
  });
  if (!response.ok) console.error(`Resend refused a sign-in email: ${response.status} ${await response.text()}`);
}

export function isLocal(env: Bindings): boolean {
  return new URL(env.BASE_URL).hostname === "localhost";
}
