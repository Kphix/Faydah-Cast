/** Stands in for Google Calendar and Outlook in the tests: it keeps events in memory and answers the few requests the app makes. */
interface Kept { id: string; mark: string; key: string; startsAt: number; endsAt: number; title: string; note: string; busy: boolean; raw: Record<string, any> }

export class FakeCalendars {
  events = new Map<string, Kept>();
  /** Everything asked, as "google POST /token". */
  asked: string[] = [];
  /** The lasting tokens that work now. Microsoft swaps one for a new one each time. */
  tokens = new Set<string>();
  scope = { google: "openid email https://www.googleapis.com/auth/calendar.events.owned", microsoft: "openid profile https://graph.microsoft.com/Calendars.ReadWrite" };
  account = "ada@work.example";
  isDown = false;
  /** Refuses this many edits, as a busy calendar does. */
  refuse = 0;
  #count = 0;
  challenges = new Map<string, string>();

  all = () => [...this.events.values()].sort((a, b) => a.startsAt - b.startsAt);

  /** The page where someone agrees. Gives back the address they are sent to. */
  async agree(page: string): Promise<string> {
    const query = new URL(page).searchParams;
    const code = `code-${++this.#count}`;
    this.challenges.set(code, query.get("code_challenge")!);
    return `${query.get("redirect_uri")}?${new URLSearchParams({ code, state: query.get("state")! })}`;
  }

  async handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const service = url.host.startsWith("microsoft") || url.pathname.startsWith("/common") || url.pathname.startsWith("/v1.0") ? "microsoft" : "google";
    this.asked.push(`${service} ${request.method} ${url.pathname}`);
    if (this.isDown) return new Response("Down", { status: 503 });
    if (url.pathname.endsWith("/token")) return this.#token(service, new URLSearchParams(await request.text()));
    if (url.pathname === "/revoke") { this.tokens.delete(new URLSearchParams(await request.text()).get("token")!); return Response.json({}); }
    if (!this.tokens.has(request.headers.get("authorization")?.replace("Bearer access ", "") ?? "")) return new Response("No", { status: 401 });
    if (url.pathname === "/batch/calendar/v3") return this.#googleBatch(request);
    if (url.pathname === "/v1.0/$batch") {
      const { requests } = await request.json() as { requests: { id: string; method: string; url: string; body?: any }[] };
      if (requests.length > 20) return new Response("Too many", { status: 400 });
      // Outlook answers in any order.
      return Response.json({ responses: requests.map(({ id, method, url, body }) => { const [status, reply] = this.#edit("microsoft", method, url, body); return { id, status, body: reply }; }).reverse() });
    }
    if (request.method === "GET" && url.pathname === "/calendar/v3/calendars/primary/events") {
      const [from, to, mark] = [Date.parse(url.searchParams.get("timeMin")!), Date.parse(url.searchParams.get("timeMax")!), url.searchParams.get("privateExtendedProperty")!.replace("madeBy=", "")];
      return Response.json({ items: this.all().filter((one) => one.mark === mark && !(one.endsAt < from || one.startsAt > to)).map(({ raw, id }) => ({ id, ...raw })) });
    }
    if (request.method === "GET" && url.pathname === "/v1.0/me/events") {
      const starts = [...url.searchParams.get("$filter")!.matchAll(/startswith\(ep\/value, '([^']+)'\)/g)].map(([, one]) => one!);
      return Response.json({ value: this.all().filter((one) => starts.some((start) => `${one.mark}/${one.key}`.startsWith(start))).map(({ raw, id }) => ({ id, ...raw })) });
    }
    return new Response("Not here", { status: 404 });
  }

  async #token(service: "google" | "microsoft", values: URLSearchParams): Promise<Response> {
    if (values.get("client_id") !== `${service}-id` || values.get("client_secret") !== `${service}-secret`) return Response.json({ error: "invalid_client" }, { status: 401 });
    if (values.get("grant_type") === "authorization_code") {
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(values.get("code_verifier")!));
      const challenge = btoa(String.fromCharCode(...new Uint8Array(hash))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      if (this.challenges.get(values.get("code")!) !== challenge) return Response.json({ error: "invalid_grant" }, { status: 400 });
      this.challenges.delete(values.get("code")!);
    } else if (!this.tokens.has(values.get("refresh_token")!)) return Response.json({ error: "invalid_grant" }, { status: 400 });
    const old = values.get("refresh_token");
    const token = old && service === "google" ? old : `refresh-${++this.#count}`;
    if (old) this.tokens.delete(old);
    this.tokens.add(token);
    const claims = btoa(JSON.stringify(service === "google" ? { email: this.account } : { preferred_username: this.account }));
    return Response.json({ access_token: `access ${token}`, ...(service === "microsoft" || values.has("code") ? { refresh_token: token } : {}), scope: this.scope[service], id_token: `x.${claims}.x` });
  }

  #edit(service: "google" | "microsoft", method: string, path: string, body?: any): [number, unknown] {
    if (this.refuse > 0) { this.refuse -= 1; return [429, { error: { message: "Slow down" } }]; }
    const id = method === "POST" ? `event-${++this.#count}` : path.split("/").at(-1)!;
    if (method !== "POST" && !this.events.has(id)) return [404, {}];
    if (method === "DELETE") { this.events.delete(id); return [204, undefined]; }
    const raw = { ...this.events.get(id)?.raw, ...body };
    this.#keep(service, id, raw);
    return [200, { id }];
  }

  #keep(service: "google" | "microsoft", id: string, raw: any) {
    const zone = service === "microsoft" ? "Z" : "";
    const mark = service === "google" ? [raw.extendedProperties.private.madeBy, raw.extendedProperties.private.block] : raw.singleValueExtendedProperties[0].value.split("/");
    this.events.set(id, {
      id, raw, mark: mark[0], key: mark[1], startsAt: Date.parse(raw.start.dateTime + zone), endsAt: Date.parse(raw.end.dateTime + zone),
      title: raw.summary ?? raw.subject, note: raw.description ?? raw.body?.content, busy: raw.transparency === "opaque" || raw.showAs === "busy",
    });
  }

  /** What someone does by dragging a block in their own calendar. */
  drag(id: string, startsAt: number, minutes: number) {
    const { raw } = this.events.get(id)!;
    const service = raw.subject === undefined ? "google" : "microsoft";
    const at = (ms: number) => new Date(ms).toISOString().slice(0, service === "microsoft" ? 19 : undefined);
    this.#keep(service, id, { ...raw, start: { dateTime: at(startsAt) }, end: { dateTime: at(startsAt + minutes * 60_000) } });
  }

  async #googleBatch(request: Request): Promise<Response> {
    const edge = /boundary=(.+)$/.exec(request.headers.get("content-type")!)![1]!;
    const parts = new TextDecoder().decode(await request.arrayBuffer()).split(`--${edge}`).slice(1, -1);
    if (parts.length > 50) return new Response("Too many", { status: 400 });
    const answers = parts.map((part) => {
      const [, id] = /Content-ID: <(\d+)>/.exec(part)!;
      const [, method, path] = /(POST|PATCH|DELETE) (\S+) HTTP/.exec(part)!;
      const json = part.includes("{") ? JSON.parse(part.slice(part.indexOf("{"), part.lastIndexOf("}") + 1)) : undefined;
      const [status, body] = this.#edit("google", method!, path!, json);
      return `--theirs\r\nContent-Type: application/http\r\nContent-ID: <response-${id}>\r\n\r\nHTTP/1.1 ${status} Whatever\r\nContent-Type: application/json\r\n\r\n${body ? JSON.stringify(body, null, 1) : ""}\r\n`;
    });
    return new Response(`${answers.join("")}--theirs--`, { headers: { "content-type": "multipart/mixed; boundary=theirs" } });
  }
}
