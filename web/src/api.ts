import { say, translate } from "./say";

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, options: { method?: string; body?: unknown; raw?: Blob; keepalive?: boolean } = {}): Promise<T> {
  const { method = "GET", body, raw, keepalive } = options;
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      keepalive,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? raw : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, say`You seem to be offline. Check your connection and try again.`);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, translate((data as { message?: string } | null)?.message ?? "Something went wrong. Please try again."));
  return data as T;
}
