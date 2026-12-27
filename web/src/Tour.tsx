import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { api } from "./api";
import { player } from "./player";
import { go, path } from "./router";
import { say } from "./say";
import { me, Store } from "./state";
import { Loading } from "./ui";
import { tour } from "./wording";

/** They asked for it from the You page. */
const asked = new Store(false);
/** It has been on the screen since the app opened, so the upgrade invitation waits for another day. */
let wasShown = false;
export const tourComesFirst = () => wasShown || me.get()?.tour === true;

const tab = (address: string) => `#main-tabs a[href="${address}"]:not(.brand)`;
/** What each step points at. The player step points at nothing, because the player is only there while something plays. */
const TARGETS: Record<string, string | null> = {
  home: tab("/"), listen: "main .shelf .card .picture, main ul.episodes > li", time: "main .when", player: null, top: ".hometop .round", goals: ".goal .seed",
  library: tab("/library"), daily: tab("/daily"), manage: tab("/admin"), you: tab("/account"),
};
interface Box { top: number; left: number; width: number; height: number }

function find(id: string): Element[] {
  const target = TARGETS[id];
  if (!target) return [];
  const found = [...document.querySelectorAll(target)].filter((element) => element.checkVisibility());
  return id === "top" ? found : found.slice(0, 1);
}
function around(elements: Element[]): Box | null {
  if (!elements.length) return null;
  const boxes = elements.map((element) => element.getBoundingClientRect());
  const [top, left] = [Math.min(...boxes.map((box) => box.top)) - 6, Math.min(...boxes.map((box) => box.left)) - 6];
  return { top, left, width: Math.max(...boxes.map((box) => box.right)) + 6 - left, height: Math.max(...boxes.map((box) => box.bottom)) + 6 - top };
}

/** The address behind "Show me around". */
export function TourPage() {
  useEffect(() => { asked.set(true); go("/", { replace: true }); }, []);
  return <Loading />;
}

/** Offered on the home page only, and never over something that is playing. */
export function Tour() {
  const who = me.use();
  const here = path.use();
  const wanted = asked.use();
  const [open, setOpen] = useState(false);
  const isDue = here === "/" && who?.ready === true && (wanted || who.tour);
  useEffect(() => {
    if (!isDue || open) return;
    // The page fills in first, so there is something to point at. It doesn't wait for long, in case there are no episodes yet.
    const since = Date.now();
    const timer = setInterval(() => {
      if (find("listen").length === 0 && Date.now() - since < 2000) return;
      clearInterval(timer);
      if (wanted || !(player.get().playing || player.get().waiting)) setOpen(true);
    }, 100);
    return () => clearInterval(timer);
  }, [isDue, wanted, open]);
  if (!open || here !== "/") return null;
  return <Walk skipOffer={wanted} onClose={() => { asked.set(false); setOpen(false); }} />;
}

function Walk({ skipOffer, onClose }: { skipOffer: boolean; onClose: () => void }) {
  const sheet = useRef<HTMLDialogElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const [steps, setSteps] = useState<typeof tour.steps>([]);
  const [at, setAt] = useState<number | "offer" | "end" | "later">("offer");
  const [box, setBox] = useState<Box | null>(null);
  const step = typeof at === "number" ? steps[at]! : null;
  const target = step?.id ?? (at === "offer" ? null : "you");

  const start = () => {
    setSteps(tour.steps.filter(({ id }) => TARGETS[id] === null || find(id).length > 0));
    setAt(0);
  };
  /** Kept with their account, so it isn't offered again on their other devices. */
  const settle = (again: boolean) => {
    setAt(again ? "later" : "end");
    me.set({ ...me.get()!, tour: false });
    api("/me/tour", { method: "PUT", body: { again } }).catch((error) => console.warn("Walkthrough choice not saved:", error));
  };
  useEffect(() => {
    wasShown = true;
    sheet.current?.showModal();
    if (skipOffer) start();
  }, []);
  useLayoutEffect(() => {
    if (!target) return setBox(null);
    const elements = find(target);
    elements[0]?.scrollIntoView({ block: "start", behavior: "instant" });
    const measure = () => setBox(around(elements));
    measure();
    addEventListener("resize", measure);
    addEventListener("scroll", measure);
    return () => { removeEventListener("resize", measure); removeEventListener("scroll", measure); };
  }, [target]);
  useEffect(() => next.current?.focus({ preventScroll: true }), [at]);

  const { title, body } = step ?? tour[at as "offer" | "end" | "later"];
  const isOver = at === "end" || at === "later";
  const isLow = box !== null && box.top + box.height / 2 > innerHeight / 2;
  return (
    <dialog class="tour" ref={sheet} aria-label={say`Walkthrough`} onCancel={(event) => { event.preventDefault(); if (isOver) onClose(); else settle(at === "offer"); }}>
      {box ? <div class="ring" style={{ top: `${box.top}px`, left: `${box.left}px`, width: `${box.width}px`, height: `${box.height}px` }} /> : <div class="shade" />}
      <div class={`step ${box === null ? "" : isLow ? "above" : "below"}`} style={box === null ? undefined : isLow ? { bottom: `${innerHeight - box.top + 14}px` } : { top: `${box.top + box.height + 14}px` }}>
        <div aria-live="polite">
          {step && <p class="meta">{say`${(at as number) + 1} of ${steps.length}`}</p>}
          <h2>{title}</h2>
          <p>{body}</p>
        </div>
        {at === "offer" && (
          <div class="choices">
            <button ref={next} class="primary" onClick={start}>{say`Show me around`}</button>
            <button class="quiet" onClick={() => settle(true)}>{say`Remind me later`}</button>
            <button class="quiet" onClick={() => settle(false)}>{say`Don't show me again`}</button>
          </div>
        )}
        {step && (
          <div class="actions">
            <button ref={next} class="primary" onClick={() => (at === steps.length - 1 ? settle(false) : setAt((at as number) + 1))}>{say`Next`}</button>
            {(at as number) > 0 && <button class="quiet" onClick={() => setAt((at as number) - 1)}>{say`Back`}</button>}
            <button class="quiet hide" onClick={() => settle(false)}>{say`Hide`}</button>
          </div>
        )}
        {isOver && <div class="actions"><button ref={next} class="primary" onClick={onClose}>{say`Got it`}</button></div>}
      </div>
    </dialog>
  );
}
