import { useState } from "preact/hooks";
import { share } from "./wording";
import type { Episode } from "../../shared/types";
import { Icon } from "./ui";
import { say } from "./say";

/** Opens the phone's own share menu. Where there isn't one, or for `copyOnly`, it copies the link. */
export function ShareLink({ url, title, text, label, copyOnly = false, onProblem }: { url: string; title?: string; text?: string; label: string; copyOnly?: boolean; onProblem: (message: string | null) => void }) {
  const [copied, setCopied] = useState(false);
  const send = async () => {
    onProblem(null);
    try {
      if (navigator.share && !copyOnly) return await navigator.share({ title, text, url });
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch (error) {
      if ((error as DOMException).name !== "AbortError") onProblem(say`This device couldn't share it. You can copy this link instead: ${url}`);
    }
  };
  return <button class="quiet" onClick={() => void send()}><Icon name={copied ? "check" : "share"} /><span aria-live="polite">{copied ? say`Link copied` : label}</span></button>;
}

export function ShareButton({ episode, onProblem }: { episode: Episode; onProblem: (message: string | null) => void }) {
  return <ShareLink url={`${location.origin}/episode/${episode.id}?from=share`} title={episode.title} text={share.message(episode.title, episode.summary)} label={say`Share`} onProblem={onProblem} />;
}
