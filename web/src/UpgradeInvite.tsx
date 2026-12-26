import { useEffect, useRef, useState } from "preact/hooks";
import { brand } from "../../brand/brand";
import type { InviteFacts } from "../../brand/upgrade";
import { upgrade } from "./wording";
import type { Invite } from "../../shared/types";
import { api } from "./api";
import { lastFreeDay } from "./format";
import { player } from "./player";
import { go } from "./router";
import { me } from "./state";

export function InviteCard({ invite, onAnswer }: { invite: InviteFacts; onAnswer: (outcome: "closed" | "accepted") => void }) {
  const sheet = useRef<HTMLDialogElement>(null);
  useEffect(() => sheet.current?.showModal(), []);
  const { headline, body } = invite.kind === "becomingPaid" ? upgrade.becomingPaid(invite.title, lastFreeDay(invite.paidFrom)) : invite.kind === "newEpisodes" ? upgrade.newEpisodes(invite.titles) : upgrade.fewLeft(invite.left, invite.written);
  return (
    <dialog class="sheet" ref={sheet} aria-label={headline} onCancel={() => onAnswer("closed")}>
      <h2>{headline}</h2>
      <p>{body}</p>
      <div class="actions">
        <button class="primary" onClick={() => onAnswer("accepted")}>{upgrade.accept}</button>
        <button class="quiet" onClick={() => onAnswer("closed")}>{upgrade.close}</button>
      </div>
    </dialog>
  );
}

/** Shown on the home page only, and never over something that is playing. */
export function UpgradeInvite() {
  const [invite, setInvite] = useState<Invite | null>(null);
  useEffect(() => {
    if (!brand.features.upgradeInvite || !me.get()?.canBuy || player.get().playing || player.get().waiting) return;
    api<Invite | null>("/invite", { method: "POST", body: {} }).then(setInvite, (error) => console.warn("No invitation:", error));
  }, []);
  if (!invite) return null;
  return <InviteCard invite={invite} onAnswer={(outcome) => {
    api(`/invite/${invite.id}`, { method: "PUT", body: { outcome } }).catch((error) => console.warn("Answer not recorded:", error));
    setInvite(null);
    if (outcome === "accepted") go("/upgrade");
  }} />;
}
