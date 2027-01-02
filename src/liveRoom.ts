import { DurableObject } from "cloudflare:workers";
import { brand } from "../brand/brand";
import type { ToHost, ToListener } from "../shared/types";
import type { Bindings } from "./env";
import { endClass, sortMessages } from "./live";

/** New listeners get the last moments first, so the sound starts at once instead of after the phone has gathered enough. */
const START_WITH_MS = 2_500;
/** A phone this far behind is let go. It joins again by itself, at the live moment. At 64 kbps this is about 30 seconds. */
const MOST_WAITING_BYTES = 240_000;
const LARGEST_PIECE = 64_000;
/** How often the number of listeners is sent out while it changes. */
const COUNT_EVERY_MS = 2_000;
/** The close code that tells an older page of the owner's that a newer one has taken over. */
const REPLACED = 4001;

const HOST = "host";
const LISTENER = "listener";

/** One live class. The owner's voice comes in as pieces of MP3, and goes out to everyone as one endless MP3 each. Nothing is stored. */
export class LiveRoom extends DurableObject<Bindings> {
  private ears = new Set<ReadableStreamDefaultController<Uint8Array>>();
  private recent: { at: number; piece: Uint8Array }[] = [];
  private muted = false;
  private most = 0;
  private counting: ReturnType<typeof setTimeout> | null = null;

  constructor(ctx: DurableObjectState, env: Bindings) {
    super(ctx, env);
    // Tells a page that its line still works, without waking anything here.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  /** The Worker has already checked who is asking. Its `as` says which way in this is. */
  override async fetch(request: Request): Promise<Response> {
    const { searchParams } = new URL(request.url);
    const as = searchParams.get("as");
    if (as === "ear") return this.hear();
    const { 0: theirs, 1: ours } = new WebSocketPair();
    if (as === HOST) {
      for (const older of this.ctx.getWebSockets(HOST)) older.close(REPLACED, "Opened somewhere else");
      this.ctx.acceptWebSocket(ours, [HOST]);
      await this.ctx.storage.deleteAlarm();
      this.tellHost({ type: "listening", listening: this.ears.size });
      this.tellState();
    } else {
      this.ctx.acceptWebSocket(ours, [LISTENER, `user:${searchParams.get("user")}`]);
      this.send(ours, this.state());
    }
    return new Response(null, { status: 101, webSocket: theirs });
  }

  /** Called as the class is made, so one the owner's page never reached doesn't stay on for ever. */
  async expect(classId: string) {
    await this.ctx.storage.put("class", classId);
    await this.ctx.storage.setAlarm(Date.now() + brand.live.endsAfterMinutes * 60_000);
  }

  private hear(): Response {
    let ear: ReadableStreamDefaultController<Uint8Array>;
    const sound = new ReadableStream<Uint8Array>({
      start: (controller) => {
        ear = controller;
        const from = Date.now() - START_WITH_MS;
        for (const { at, piece } of this.recent) if (at >= from) controller.enqueue(piece);
        this.ears.add(controller);
        this.count();
      },
      cancel: () => this.forget(ear),
    }, { highWaterMark: MOST_WAITING_BYTES, size: (piece) => piece.byteLength });
    return new Response(sound, { headers: { "content-type": "audio/mpeg", "cache-control": "no-store, no-transform", "x-content-type-options": "nosniff" } });
  }

  private forget(ear: ReadableStreamDefaultController<Uint8Array>) {
    if (this.ears.delete(ear)) this.count();
  }

  private pass(piece: Uint8Array) {
    const now = Date.now();
    this.recent.push({ at: now, piece });
    while (this.recent[0]!.at < now - START_WITH_MS) this.recent.shift();
    for (const ear of this.ears) {
      try {
        ear.enqueue(piece);
        if (ear.desiredSize! <= 0) {
          ear.close();
          this.forget(ear);
        }
      } catch {
        this.forget(ear); // They had already gone.
      }
    }
  }

  private send(socket: WebSocket, message: ToHost | ToListener) {
    try {
      socket.send(JSON.stringify(message));
    } catch { /* It is closing. */ }
  }
  private tellHost(message: ToHost) {
    for (const socket of this.ctx.getWebSockets(HOST)) this.send(socket, message);
  }
  private hostIsHere = () => this.ctx.getWebSockets(HOST).some((socket) => socket.readyState === WebSocket.OPEN);
  private state = (): ToListener => ({ type: "state", muted: this.muted, here: this.hostIsHere(), listening: this.ears.size });
  private tellState() {
    const state = this.state();
    for (const socket of this.ctx.getWebSockets(LISTENER)) this.send(socket, state);
  }

  private count() {
    this.most = Math.max(this.most, this.ears.size);
    this.counting ??= setTimeout(() => {
      this.counting = null;
      this.tellHost({ type: "listening", listening: this.ears.size });
      this.tellState();
    }, COUNT_EVERY_MS);
  }

  /** Listeners type through the app's ordinary requests, so anything a listener sends here is ignored. */
  override webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    if (!this.ctx.getTags(socket).includes(HOST)) return;
    if (typeof message !== "string") {
      if (message.byteLength > 0 && message.byteLength <= LARGEST_PIECE) this.pass(new Uint8Array(message));
      return;
    }
    const muted = message === "muted";
    if (muted === this.muted) return;
    this.muted = muted;
    this.tellState();
  }

  override async webSocketClose(socket: WebSocket) {
    try {
      socket.close(); // Answers theirs, so their page knows at once.
    } catch { /* It is closed already. */ }
    if (!this.ctx.getTags(socket).includes(HOST) || this.ctx.getWebSockets(HOST).some((other) => other !== socket && other.readyState === WebSocket.OPEN)) return;
    await this.ctx.storage.setAlarm(Date.now() + brand.live.endsAfterMinutes * 60_000);
    this.tellState();
  }
  override webSocketError(socket: WebSocket) {
    return this.webSocketClose(socket);
  }

  /** The owner never came back, so the class ends instead of staying on all night. */
  override async alarm() {
    const id = await this.ctx.storage.get<string>("class");
    if (!id || this.hostIsHere()) return;
    await endClass(this.env, id, Date.now());
    await this.end(id);
  }

  /** A listener typed something, or the owner changed something from another page. */
  changed() {
    this.tellHost({ type: "changed" });
  }

  answered(people: { user: string; ids: number[] }[], answered: boolean) {
    for (const { user, ids } of people) for (const socket of this.ctx.getWebSockets(`user:${user}`)) this.send(socket, { type: "answered", ids, answered });
  }

  /** Carries on after this returns, so the owner's page isn't kept waiting. */
  sort(classId: string, claimedAt: number) {
    this.ctx.waitUntil(sortMessages(this.env, classId, claimedAt).then(() => this.changed()));
  }

  async end(classId: string) {
    if (this.most > 0) await this.env.MAIN_DB.prepare("UPDATE live_classes SET most_listening = MAX(most_listening, ?) WHERE id = ?").bind(this.most, classId).run();
    for (const socket of this.ctx.getWebSockets()) {
      this.send(socket, { type: "ended" });
      socket.close(1000, "The class has ended");
    }
    for (const ear of this.ears) {
      try {
        ear.close();
      } catch { /* They had already gone. */ }
    }
    this.ears.clear();
    this.recent = [];
    if (this.counting !== null) clearTimeout(this.counting);
    this.counting = null;
    await this.ctx.storage.deleteAll();
    await this.ctx.storage.deleteAlarm();
  }
}
