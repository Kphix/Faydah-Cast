import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { AppContext } from "./env";

export const DAY_MS = 86_400_000;

export function fail(status: ContentfulStatusCode, message: string): never {
  throw new HTTPException(status, { message });
}

export async function readJson(c: AppContext): Promise<Record<string, unknown>> {
  const body = await c.req.json().catch(() => null);
  if (typeof body !== "object" || body === null || Array.isArray(body)) fail(400, "That request was not understood.");
  return body as Record<string, unknown>;
}

export function text(value: unknown, name: string, max: number, required = true): string {
  if (value === undefined || value === null) value = "";
  if (typeof value !== "string") fail(400, `${name} must be text.`);
  const trimmed = value.trim();
  if (required && !trimmed) fail(400, `${name} is needed.`);
  if (trimmed.length > max) fail(400, `${name} can be at most ${max} characters.`);
  return trimmed;
}

/** Small letters, because that is how sign-in saves them. */
export function emailAddress(value: unknown): string {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) fail(400, "Enter a full email address.");
  return email;
}

export function whole(value: unknown, name: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) fail(400, `${name} must be a number.`);
  const rounded = Math.round(value);
  if (rounded < min || rounded > max) fail(400, `${name} is out of range.`);
  return rounded;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function uuid(value: unknown, name: string): string {
  if (typeof value !== "string" || !UUID.test(value)) fail(400, `${name} is not valid.`);
  return value;
}

export async function keyedHash(secret: string, value: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A name every part of the app can use, such as "America/Edmonton". */
export function timeZone(value: unknown): string {
  try {
    return new Intl.DateTimeFormat("en", { timeZone: text(value, "Time zone", 60) }).resolvedOptions().timeZone;
  } catch {
    return "UTC";
  }
}

/** How many minutes after midnight it is in a time zone. */
export function localMinutes(at: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(at);
  const part = (type: string) => Number(parts.find((one) => one.type === type)!.value);
  return part("hour") * 60 + part("minute");
}

/** The UTC date a time falls on, such as "2026-12-25". */
export function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}
