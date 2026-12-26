import type { Bindings } from "./env";
import { keyedHash } from "./util";

/** Stripe keeps answering in this version's shapes, whatever it changes later. */
export const VERSION = "2026-02-25.clover";
/** An event signed longer ago than this could be a copy someone kept. */
const FRESH_SECONDS = 5 * 60;

type Value = string | number | boolean | undefined | Params | (string | Params)[];
export interface Params { [name: string]: Value }

export class StripeError extends Error {
  constructor(readonly status: number, readonly code: string | undefined, readonly param: string | undefined, message: string) {
    super(message);
  }
}

/** Stripe takes nested values as a[b][0]=c. */
function flatten(params: Params, inside = "", into = new URLSearchParams()): URLSearchParams {
  const put = (name: string, value: Value) => {
    if (value === undefined) return;
    if (Array.isArray(value)) value.forEach((one, i) => put(`${name}[${i}]`, one));
    else if (typeof value === "object") flatten(value, name, into);
    else into.append(name, String(value));
  };
  for (const [name, value] of Object.entries(params)) put(inside ? `${inside}[${name}]` : name, value);
  return into;
}

export const isLiveKey = (env: Bindings) => /^(sk|rk)_live_/.test(env.STRIPE_SECRET_KEY ?? "");

export async function stripe<T>(env: Bindings, method: "GET" | "POST" | "DELETE", path: string, params: Params = {}): Promise<T> {
  const values = flatten(params);
  const inUrl = method === "GET" && values.size > 0 ? `?${values}` : "";
  const response = await fetch(`${env.STRIPE_URL || "https://api.stripe.com"}/v1/${path}${inUrl}`, {
    method,
    headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "stripe-version": VERSION },
    body: method === "POST" ? values : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const reply = await response.json<{ error?: { code?: string; param?: string; message?: string } }>().catch(() => null);
  if (!response.ok || !reply) throw new StripeError(response.status, reply?.error?.code, reply?.error?.param, `Stripe refused ${method} ${path}: ${response.status} ${reply?.error?.message ?? ""}`);
  return reply as T;
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let different = 0;
  for (let i = 0; i < a.length; i++) different |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return different === 0;
}

/** Whether Stripe sent this, going by its signature over the exact text that arrived. */
export async function signedByStripe(secret: string, header: string, body: string, now: number): Promise<boolean> {
  const parts = header.split(",").map((part) => part.trim().split("=", 2) as [string, string | undefined]);
  const time = parts.find(([name]) => name === "t")?.[1] ?? "";
  if (!/^\d+$/.test(time) || Math.abs(now / 1000 - Number(time)) > FRESH_SECONDS) return false;
  const expected = await keyedHash(secret, `${time}.${body}`);
  return parts.some(([name, value]) => name === "v1" && value !== undefined && sameText(value, expected));
}
