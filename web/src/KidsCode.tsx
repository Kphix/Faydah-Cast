import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "./api";
import { enterKids } from "./kids";
import { say } from "./say";
import { me } from "./state";
import { Icon, Problem } from "./ui";

const LENGTH = 4;

/** Four numbers on big buttons. While choosing a code the numbers show, so a slip is seen before it is saved. */
export function CodePad({ title, about, shows = false, onCode, children }: { title: string; about: string; shows?: boolean; onCode: (code: string) => Promise<void>; children?: ComponentChildren }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const send = async (whole: string) => {
    setBusy(true);
    try {
      await onCode(whole);
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setCode("");
      setBusy(false);
    }
  };
  const press = (digit: string) => {
    if (busy || code.length === LENGTH) return;
    setError(null);
    setCode(code + digit);
    if (code.length + 1 === LENGTH && !shows) void send(code + digit);
  };
  const undo = () => setCode(code.slice(0, -1));
  useEffect(() => { box.current?.focus(); }, []);
  return (
    <div class="code-pad" ref={box} tabIndex={-1} onKeyDown={(event) => { if (/^\d$/.test(event.key)) press(event.key); else if (event.key === "Backspace") undo(); }}>
      <h2>{title}</h2>
      <p>{about}</p>
      <div class="code-dots" role="status" aria-label={say`${code.length} of ${LENGTH} numbers typed`}>
        {Array.from({ length: LENGTH }, (_, i) => <span key={i} class={i < code.length ? "on" : undefined}>{shows ? code[i] : ""}</span>)}
      </div>
      {error && <Problem message={error} />}
      <div class="code-keys" dir="ltr">
        {[..."123456789"].map((digit) => <button key={digit} type="button" onClick={() => press(digit)}>{digit}</button>)}
        <span />
        <button type="button" onClick={() => press("0")}>0</button>
        <button type="button" class="undo" disabled={code.length === 0} onClick={undo}>{say`Undo`}</button>
      </div>
      {shows && <button type="button" class="primary" disabled={busy || code.length < LENGTH} onClick={() => send(code)}>{say`Use this code`}</button>}
      {children}
    </div>
  );
}

export async function saveCode(code: string, old?: string): Promise<void> {
  await api("/kids/code", { method: "PUT", body: { code, old } });
  const who = me.get();
  if (who?.kids) me.set({ ...who, kids: { hasCode: true } });
}

/** Proves it is the parent with a sign-in code from their email, then lets them choose a new parent code. */
export function ForgotCode({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const { email } = me.use()!;
  const [stage, setStage] = useState<"ask" | "sent" | "choose">("ask");
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (work: () => Promise<unknown>, next: typeof stage) => {
    setBusy(true);
    setError(null);
    await work().then(() => setStage(next), (problem: Error) => setError(problem.message));
    setBusy(false);
  };
  const ask = () => run(() => api("/auth/email-otp/send-verification-otp", { method: "POST", body: { email, type: "sign-in" } }), "sent");
  const enter = () => run(() => api("/auth/sign-in/email-otp", { method: "POST", body: { email, otp: otp.replace(/\s/g, "") } }).catch((problem: { status?: number }) => {
    if (problem.status === 400) throw new Error(say`That code isn't right, or it has expired. Check it, or ask for a new one.`);
    if (problem.status === 403) throw new Error(say`Too many wrong tries. Ask for a new code.`);
    throw problem;
  }), "choose");
  if (stage === "choose") return <CodePad key="new" title={say`Choose a new code`} about={say`Pick four numbers your child won't guess.`} shows onCode={async (code) => { await saveCode(code); onDone(); }} />;
  return (
    <form class="code-pad" onSubmit={(event) => { event.preventDefault(); void (stage === "ask" ? ask() : enter()); }}>
      <h2>{say`Forgot your code?`}</h2>
      <p>{stage === "ask" ? say`We'll email a sign-in code to the address you use here. Type it, then choose a new parent code.` : say`We sent it to your email. It works for five minutes.`}</p>
      {stage === "sent" && <label>{say`Six-digit code`}<input class="code" inputMode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,8}" maxLength={8} required value={otp} onInput={(event) => setOtp(event.currentTarget.value)} /></label>}
      <button class="primary" disabled={busy}>{stage === "ask" ? say`Email me a code` : say`Continue`}</button>
      {error && <Problem message={error} />}
      <div class="actions"><button type="button" class="quiet" onClick={onBack}>{say`Back`}</button>{stage === "sent" && <button type="button" class="quiet" disabled={busy} onClick={ask}>{say`Send a new code`}</button>}</div>
    </form>
  );
}

/** A frosted pane over the page. Escape and the phone's Back close it. */
export function Pane({ label, onClose, children }: { label: string; onClose: () => void; children: ComponentChildren }) {
  const pane = useRef<HTMLDialogElement>(null);
  useEffect(() => { pane.current?.showModal(); }, []);
  return <dialog class="sheet" ref={pane} aria-label={label} onClose={onClose}>{children}</dialog>;
}

/** On the home page. The first time, the parent chooses a code before their child goes in. */
export function KidsCard() {
  const who = me.use();
  const [choosing, setChoosing] = useState(false);
  if (!who?.kids) return null;
  return (
    <section class="kids-card">
      <svg viewBox="0 0 358 178" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path fill="#17324a" d="M0 0H358V178H0z" /><circle cx="286" cy="58" r="34" fill="#f3e6bd" /><circle cx="300" cy="48" r="31" fill="#17324a" /><g fill="#f3e6bd"><circle cx="210" cy="30" r="2" /><circle cx="236" cy="72" r="1.5" /><circle cx="336" cy="26" r="2" /><circle cx="330" cy="92" r="1.5" /></g><path fill="#0f6f93" d="M0 128C70 104 170 142 358 104V178H0z" /><path fill="#7d6726" d="M0 160C90 132 220 168 358 134V178H0z" /></svg>
      <h2>{say`Kids stories`}</h2>
      <p>{say`A space of their own, locked with your code.`}</p>
      <button class="primary" onClick={() => (who.kids!.hasCode ? enterKids() : setChoosing(true))}><Icon name="lock" size={20} />{say`Open for my child`}</button>
      {choosing && (
        <Pane label={say`Choose a parent code`} onClose={() => setChoosing(false)}>
          <CodePad title={say`Choose a parent code`} about={say`Your child needs it to leave Kids stories. You type it each time you come out.`} shows onCode={async (code) => { await saveCode(code); enterKids(); }}>
            <button type="button" class="quiet" onClick={() => setChoosing(false)}>{say`Not now`}</button>
          </CodePad>
        </Pane>
      )}
    </section>
  );
}
