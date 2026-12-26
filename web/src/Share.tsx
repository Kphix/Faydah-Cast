import { useState } from "preact/hooks";
import { share } from "./wording";
import type { Episode } from "../../shared/types";
import { Icon } from "./ui";
import { say } from "./say";

/** Opens the phone's own share menu. Where there isn't one, it copies the link. */
export function ShareButton({ episode, onProblem }: { episode: Episode; onProblem: (message: string | null) => void }) {
  const [copied, setCopied] = useState(false);
  const send = async () => {
    onProblem(null);
    const url = `${location.origin}/episode/${episode.id}?from=share`;
    try {
      if (navigator.share) return await navigator.share({ title: episode.title, text: share.message(episode.title, episode.summary), url });
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch (error) {
      if ((error as DOMException).name !== "AbortError") onProblem(say`This device couldn't share it. You can copy this link instead: ${url}`);
    }
  };
  return <button class="quiet" onClick={() => void send()}><Icon name={copied ? "check" : "share"} /><span aria-live="polite">{copied ? say`Link copied` : say`Share`}</span></button>;
}
