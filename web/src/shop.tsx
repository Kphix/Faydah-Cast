import { useEffect, useState } from "preact/hooks";
import { brand } from "../../brand/brand";
import type { MovePrice, MyMembership, Offer, Offers } from "../../shared/types";
import { api } from "./api";
import { date } from "./format";
import { levelName, opensAt } from "./levels";
import { refreshLibrary } from "./library";
import { refreshReflections } from "./reflections";
import { KeepButton } from "./leaving";
import { go, Link } from "./router";
import { locale, rich, say } from "./say";
import { me, refreshMe, useApi } from "./state";
import { Icon, Loading, Problem, useTitle } from "./ui";
import { tiers } from "./wording";

/** An amount in cents, such as CA$5.00. In Arabic it stays in that form and in one piece, or its sign and numbers would swap sides. */
export const money = (amount: number, currency: string) => {
  const text = new Intl.NumberFormat(locale && "en", { style: "currency", currency }).format(amount / 100);
  return locale ? `\u2066${text}\u2069` : text;
};

/** What a price buys, and how often it is paid. */
export function price({ amount, currency, period }: Pick<Offer, "amount" | "currency" | "period">): string {
  const cost = money(amount, currency);
  return period === "month" ? say`${cost} a month` : period === "year" ? say`${cost} a year` : cost;
}

/** Goes to a page of Stripe's. Nothing about cards is ever typed into this app. */
function useStripePage() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = async (path: string, body: Record<string, unknown> = {}) => {
    setBusy(true);
    setError(null);
    try {
      location.assign((await api<{ url: string }>(path, { method: "POST", body })).url);
    } catch (problem) {
      setError((problem as Error).message);
      setBusy(false);
    }
  };
  // Coming back with the browser's own button shows this page as it was left, with its buttons still waiting.
  useEffect(() => {
    const back = () => setBusy(false);
    addEventListener("pageshow", back);
    return () => removeEventListener("pageshow", back);
  }, []);
  return { busy, error, open };
}

export const RefundRule = () => <p class="meta">{rich`Need your money back? ${<Link to="/messages">{say`Send us a message`}</Link>}, and we'll send it back within ${brand.payments.refundDays} working days. Your bank can take longer to show it.`}</p>;

function OfferRows({ offers, stripe }: { offers: Offer[]; stripe: ReturnType<typeof useStripePage> }) {
  return (
    <ul class="offers">
      {offers.map((offer) => (
        <li key={offer.priceId}>
          <div class="about">
            <strong>{offer.kind === "episode" ? say`This episode` : offer.kind === "show" ? say`The whole show: ${offer.title}` : levelName(offer.tier)}</strong>
            <span class="meta">{offer.kind === "episode" ? say`Pay once and it stays yours.` : offer.kind === "show" ? say`Pay once for its members' episodes, including new ones.` : offer.tier === tiers[0]!.id ? say`Every episode, until you cancel.` : say`Everything at this level, until you cancel.`}</span>
            <span class="price">{price(offer)}</span>
            {offer.trialDays > 0 && <span class="meta">{say`Free for ${offer.trialDays} days, then ${price(offer)}. Cancel before then and you pay nothing.`}</span>}
          </div>
          <button class="primary" disabled={stripe.busy} onClick={() => stripe.open("/checkout", { priceId: offer.priceId })}>{offer.kind !== "tier" ? say`Buy` : offer.trialDays > 0 ? say`Try it free` : say`Join`}</button>
        </li>
      ))}
    </ul>
  );
}
const HowYouPay = ({ error }: { error: string | null }) => (
  <>
    {error && <Problem message={error} />}
    <p class="meta">{say`You pay on Stripe's secure page. We never see your card.`}</p>
    <RefundRule />
  </>
);
function OfferList({ offers }: { offers: Offer[] }) {
  const stripe = useStripePage();
  return <><OfferRows offers={offers} stripe={stripe} /><HowYouPay error={stripe.error} /></>;
}

/** What a level opens, beginning with the level below it. */
function Points({ tier }: { tier: string }) {
  const below = tiers[tiers.findIndex(({ id }) => id === tier) - 1];
  return <ul class="points">{[...(below ? [say`Everything in ${below.name}`] : []), ...opensAt(tier)].map((point) => <li key={point}><Icon name="check" size={20} />{point}</li>)}</ul>;
}

/** Each level on sale, with what it opens and what it costs. */
function Levels({ offers }: { offers: Offer[] }) {
  const stripe = useStripePage();
  return (
    <>
      {tiers.map(({ id, name }) => ({ id, name, prices: offers.filter(({ tier }) => tier === id) })).filter(({ prices }) => prices.length > 0).map(({ id, name, prices }) => (
        <section class="offer" key={id} aria-label={name}><h2>{name}</h2><Points tier={id} /><OfferRows offers={prices} stripe={stripe} /></section>
      ))}
      <HowYouPay error={stripe.error} />
    </>
  );
}

/** Changes a membership to a higher level. What it costs today is always shown before anything is charged. */
function MoveUp({ offer, from, onMoved }: { offer: Offer; from: MyMembership; onMoved: (name: string) => void }) {
  const [today, setToday] = useState<MovePrice | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = levelName(offer.tier);
  const now = levelName(from.tier);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    await work().catch((problem: Error) => setError(problem.message));
    setBusy(false);
  };
  const ask = () => run(async () => setToday(await api<MovePrice>("/membership/move/price", { method: "POST", body: { priceId: offer.priceId } })));
  const move = () => run(async () => {
    await api("/membership/move", { method: "POST", body: { priceId: offer.priceId, at: today!.at } });
    await Promise.all([refreshMe(), refreshLibrary()]);
    onMoved(name);
  });
  return (
    <section class="offer" aria-label={name}>
      <h2>{say`Move up to ${name}`}</h2>
      <Points tier={offer.tier!} />
      <p class="price">{price(offer)}</p>
      {!today ? <div class="actions"><button class="primary" disabled={busy} onClick={ask}>{say`See what you'd pay today`}</button></div> : (
        <div role="status">
          <p>{from.isTrial ? say`You pay nothing today. Your free days carry on, and then it's ${price(offer)}.`
            : say`You pay ${money(today.amount, today.currency)} today, for the time left until your next payment. From then on it's ${price(offer)}.`}</p>
          <p class="meta">{say`It uses the card you already pay with. To go back to ${now} later, cancel ${name} and join ${now} once it ends.`}</p>
          <div class="actions">
            <button class="primary" disabled={busy} onClick={move}>{say`Move up now`}</button>
            <button class="quiet" disabled={busy} onClick={() => setToday(null)}>{say`Not now`}</button>
          </div>
        </div>
      )}
      {error && <Problem message={error} />}
    </section>
  );
}

/** Stands where the Play button would be on an episode that isn't open to them. */
export const Locked = ({ offers }: { offers: Offer[] }) => (
  <section class="offer locked">
    <h2><Icon name="lock" size={20} />{say`This episode is for members`}</h2>
    {offers.length > 0 ? <OfferList offers={offers} /> : <p>{say`You can't buy it in the app yet.`}</p>}
  </section>
);

/** On a show's page, when it can be bought as a whole. */
export function BuyShow({ id }: { id: string }) {
  const { data } = useApi<Offers>(me.use()?.canBuy ? `/offers?show=${id}` : null);
  const offers = data?.offers.filter(({ kind }) => kind === "show") ?? [];
  return offers.length === 0 ? null : <section class="offer"><OfferList offers={offers} /></section>;
}

export function UpgradePage() {
  useTitle(say`Membership`);
  const who = me.use()!;
  const { data, error, reload } = useApi<Offers>("/offers");
  if (error) return <Problem message={error} retry={reload} />;
  if (!data) return <Loading />;
  return (
    <div class="narrow">
      <h1>{say`Membership`}</h1>
      {who.membership ? <Membership /> : (
        <>
          {who.paying && <p>{say`Everything for members is already open to you.`}</p>}
          {data.offers.length > 0 ? <Levels offers={data.offers} /> : !who.paying && <><Points tier={tiers[0]!.id} /><p>{say`Membership isn't open yet.`}</p></>}
        </>
      )}
    </div>
  );
}

/** What someone pays for, on their You page, or the way to it. */
export function Membership() {
  const { membership, canBuy, paying, levels } = me.use()!;
  const stripe = useStripePage();
  const [moved, setMoved] = useState<string | null>(null);
  const canRise = canBuy && paying && levels.length < tiers.length;
  const higher = useApi<Offers>(canRise ? "/offers" : null).data?.offers ?? [];
  if (!membership) {
    if (!canBuy || (paying && !(canRise && higher.length))) return null;
    return <Link to="/upgrade" class="drawer onward"><span class="about"><strong>{say`Membership`}</strong><span class="meta">{paying ? say`Move up to ${levelName(higher[0]!.tier)}` : say`Open every episode`}</span></span></Link>;
  }
  const { tier, isTrial, isLate, nextAt, endsAt } = membership;
  const cost = price(membership);
  return (
    <>
    <section class="offer">
      <h2>{levelName(tier)}</h2>
      {moved && <p role="status">{say`Everything in ${moved} is open to you now.`}</p>}
      <p>{endsAt !== null ? say`Cancelled. It stays open until ${date(endsAt)}, and nothing more is charged.`
        : isLate ? say`Your last payment didn't go through. Please check your card.`
        : isTrial && nextAt !== null ? say`Free until ${date(nextAt)}, then ${cost}.`
        : nextAt !== null ? say`${cost}. The next payment is on ${date(nextAt)}.` : cost}</p>
      <div class="actions">
        <button class="quiet" disabled={stripe.busy} onClick={() => stripe.open("/billing")}>{say`Card and receipts`}</button>
        {endsAt === null ? <Link to="/cancel" class="quiet">{say`Cancel membership`}</Link> : <KeepButton primary />}
      </div>
      {!isTrial && <RefundRule />}
      {stripe.error && <Problem message={stripe.error} />}
    </section>
    {canRise && higher.filter(({ isMove }) => isMove).map((offer) => <MoveUp key={offer.priceId} offer={offer} from={membership} onMoved={setMoved} />)}
    </>
  );
}

/** Where Stripe sends people after paying. */
export function BoughtPage() {
  useTitle(say`Thank you`);
  const [result, setResult] = useState<{ paid: boolean; kind: Offer["kind"]; to: string; tier?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const check = () => {
    setError(null);
    api<{ paid: boolean; kind: Offer["kind"]; to: string; tier?: string }>("/checkout/done", { method: "POST", body: { session: new URLSearchParams(location.search).get("session") } })
      .then(async (reply) => {
        await Promise.all([refreshMe(), refreshLibrary(), refreshReflections()]);
        setResult(reply);
      })
      .catch((problem: Error) => setError(problem.message));
  };
  useEffect(check, []);
  if (error) return <Problem message={error} retry={check} />;
  if (!result) return <Loading />;
  return (
    <div class="narrow">
      <h1>{say`Thank you`}</h1>
      <p>{!result.paid ? say`Your payment is still on its way. This opens as soon as it arrives, which can take a few days.` : result.kind === "tier" ? (result.tier === tiers[0]!.id ? say`You're a member now. Every episode is open to you.` : say`Everything in ${levelName(result.tier)} is open to you now.`) : say`It's yours now.`}</p>
      <div class="actions"><button class="primary" onClick={() => go(result.to, { replace: true })}>{result.kind === "episode" && result.paid ? say`Listen now` : say`Continue`}</button></div>
    </div>
  );
}
