import { useState } from "preact/hooks";
import { api } from "./api";
import { date } from "./format";
import { Link } from "./router";
import { price, RefundRule } from "./shop";
import { rich, say } from "./say";
import { me, refreshMe } from "./state";
import { Problem, useTitle } from "./ui";
import { leaving } from "./wording";

/** Does one thing with a membership, then looks again at how it stands. */
function useMembership() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (path: string, body: Record<string, unknown> = {}): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await api(`/membership/${path}`, { method: "POST", body });
      await refreshMe();
      return true;
    } catch (problem) {
      setError((problem as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

/** Takes a cancellation back with one tap. */
export function KeepButton({ primary = false }: { primary?: boolean }) {
  const membership = useMembership();
  return (
    <>
      <button class={primary ? "primary" : "quiet"} disabled={membership.busy} onClick={() => membership.run("keep")}>{say`Keep my membership`}</button>
      {membership.error && <Problem message={membership.error} />}
    </>
  );
}

/** Cancelling takes one tap here. Saying why is asked for once, and never needed. */
export function CancelPage() {
  useTitle(say`Cancel membership`);
  const { membership } = me.use()!;
  const change = useMembership();
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [stayed, setStayed] = useState(false);
  if (stayed) return <div class="narrow"><h1>{say`Thank you for staying`}</h1><p>{note.trim() || reason ? say`Your membership carries on as before. We'll read what you told us.` : say`Your membership carries on as before.`}</p><Link to="/" class="primary">{say`Back to home`}</Link></div>;
  if (!membership) return <div class="narrow"><h1>{say`Membership`}</h1><p>{say`You don't have a membership to cancel.`}</p></div>;
  if (membership.endsAt !== null) {
    return (
      <div class="narrow">
        <h1>{say`Your membership is cancelled`}</h1>
        <p>{say`It stays open until ${date(membership.endsAt)}, and nothing more is charged. Thank you for the time you spent with us.`}</p>
        <p>{say`If you change your mind before then, one tap keeps it.`}</p>
        <div class="actions"><Link to="/" class="primary">{say`Back to home`}</Link><KeepButton /></div>
        {!membership.isTrial && <RefundRule />}
      </div>
    );
  }
  const picked = leaving.reasons.find(({ id }) => id === reason);
  const keep = async () => {
    if ((!reason && !note.trim()) || (await change.run("concern", { reason, note }))) setStayed(true);
  };
  return (
    <div class="narrow">
      <h1>{say`Before you go`}</h1>
      <p>{membership.nextAt === null ? say`You can cancel now, and nothing more is charged.` : say`You can cancel now. Everything stays open to you until ${date(membership.nextAt)}, and nothing more is charged.`}</p>
      <fieldset class="reasons">
        <legend>{say`Why are you leaving? You can skip this.`}</legend>
        {leaving.reasons.map(({ id, name }) => <label class="check" key={id}><input type="radio" name="reason" checked={reason === id} onChange={() => setReason(id)} />{name}</label>)}
      </fieldset>
      {picked && <section class="offer" role="status"><p>{picked.answer}</p>{picked.link && <p><Link to={picked.link.opens}>{picked.link.name}</Link></p>}</section>}
      <label>{say`Is there anything that would make it better for you?`}<textarea rows={4} maxLength={2000} value={note} onInput={(event) => setNote(event.currentTarget.value)} /><span class="meta">{say`Only the publisher reads this, and may reply to you in the app.`}</span></label>
      <div class="actions">
        <button class="primary" disabled={change.busy} onClick={keep}>{say`Keep my membership`}</button>
        <button class="quiet" disabled={change.busy} onClick={() => change.run("cancel", { reason, note })}>{say`Cancel membership`}</button>
      </div>
      {change.error && <Problem message={change.error} />}
    </div>
  );
}

/** One quiet card on the home page, a few days after someone cancels. Answering it either way puts it away for good. */
export function ComeBackCard() {
  const { comeBack, membership } = me.use()!;
  const change = useMembership();
  if (!comeBack) return null;
  const { endsAt, titles } = comeBack;
  const close = () => change.run("come-back/answered");
  return (
    <section class="offer">
      {endsAt !== null ? (
        <>
          <h2>{say`Your membership ends on ${date(endsAt)}`}</h2>
          <p>{membership ? say`Would you like to keep it? It would carry on at ${price(membership)}, with nothing to set up again.` : say`Would you like to keep it?`}</p>
        </>
      ) : (
        <>
          <h2>{say`You're welcome back any time`}</h2>
          <p>{titles.length > 1 ? say`New for members since you left: ${titles[0]} and ${titles[1]}.` : titles.length === 1 ? say`New for members since you left: ${titles[0]}.` : say`Your place, your favourites and your reflections are still here.`}</p>
        </>
      )}
      <div class="actions">
        {endsAt !== null ? <button class="primary" disabled={change.busy} onClick={() => change.run("keep")}>{say`Keep my membership`}</button>
          : <Link to="/upgrade" class="primary">{say`See membership`}</Link>}
        <button class="quiet" disabled={change.busy} onClick={close}>{say`No, thank you`}</button>
      </div>
      <p class="meta">{rich`Is something holding you back? ${<Link to="/messages">{say`Send us a message`}</Link>}.`}</p>
      {change.error && <Problem message={change.error} />}
    </section>
  );
}
