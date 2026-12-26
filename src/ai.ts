import type { Bindings } from "./env";

/** Runs on Cloudflare's free plan. See developers.cloudflare.com/workers-ai/models before changing it, because some need the paid plan. */
const MODEL = "@cf/google/gemma-4-26b-a4b-it";

/** Work that was under way when the app stopped isn't started again by itself, because it may already have used some of the day's allowance. */
export const LOST_MS = 10 * 60_000;
export const GIVE_UP_MS = 60 * 60_000;

export interface Shape { name: string; schema: Record<string, unknown> }

/** The answer in the shape asked for, "busy" when it is worth asking again soon, or a problem to show the owner. */
export type Answer<T> = { written: T } | { problem: string } | "busy";

/** `read` checks the answer, and gives null if the model didn't keep to the shape. */
export async function askAI<T>(env: Bindings, system: string, content: string, shape: Shape, read: (value: any) => T | null): Promise<Answer<T>> {
  const input = {
    messages: [{ role: "system" as const, content: system }, { role: "user" as const, content }],
    max_completion_tokens: 8000,
    chat_template_kwargs: { enable_thinking: true },
    response_format: { type: "json_schema" as const, json_schema: shape },
  };
  const unusable = { problem: "The AI couldn't write this one. Try again." };
  try {
    let output: ChatCompletionsOutput;
    if (env.AI_URL) {
      const response = await fetch(env.AI_URL, { method: "POST", body: JSON.stringify(input) });
      if (!response.ok) throw new Error(await response.text());
      output = await response.json();
    } else {
      output = await env.AI.run(MODEL, input) as ChatCompletionsOutput;
    }
    const [choice] = output.choices;
    const answer = choice?.message?.content ?? "";
    let written: T | null = null;
    try {
      written = read(JSON.parse(answer.slice(answer.indexOf("{"), answer.lastIndexOf("}") + 1)));
    } catch { /* Not the JSON it was asked for. */ }
    if (written) return { written };
    console.error(`The AI's answer couldn't be used. It ended with: ${choice?.finish_reason}`);
    return unusable;
  } catch (error) {
    const message = String(error);
    console.error("Cloudflare's AI couldn't write this:", message);
    // The codes are listed at developers.cloudflare.com/workers-ai/platform/errors
    if (/\b3036\b/.test(message)) return { problem: "Today's free amount of Cloudflare's AI is used up. Try again tomorrow." };
    return /\b(3007|3008|3040)\b/.test(message) ? "busy" : unusable;
  }
}

/** Models like to mark words with asterisks, which would show as they are. */
export const plain = (value: string) => value.replace(/\*+/g, "").trim();
