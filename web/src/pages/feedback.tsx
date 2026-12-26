import { useState } from "preact/hooks";
import { api } from "../api";
import { Link } from "../router";
import { Problem, useTitle } from "../ui";
import { say } from "../say";

export function FeedbackPage() {
  useTitle(say`Send feedback`);
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"writing" | "sending" | "sent">("writing");
  const [error, setError] = useState<string | null>(null);
  const send = async (event: Event) => {
    event.preventDefault();
    setState("sending");
    setError(null);
    try {
      await api("/feedback", { method: "POST", body: { message } });
      setState("sent");
    } catch (problem) {
      setError((problem as Error).message);
      setState("writing");
    }
  };
  if (state === "sent") return <div class="narrow"><h1>{say`Thank you`}</h1><p>{say`We read every message, and we'll reply by email if you asked a question.`}</p><Link to="/" class="primary">{say`Back to home`}</Link></div>;
  return (
    <form class="narrow" onSubmit={send}>
      <h1>{say`Send feedback`}</h1>
      <label>{say`What would make this better for you?`}<textarea rows={6} required maxLength={3000} value={message} onInput={(event) => setMessage(event.currentTarget.value)} /><span class="meta">{say`We'll see your email address with it, so we can reply.`}</span></label>
      <button class="primary" disabled={state === "sending"}>{state === "sending" ? say`Sending` : say`Send`}</button>
      {error && <Problem message={error} />}
    </form>
  );
}
