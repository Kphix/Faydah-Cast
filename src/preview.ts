import { brand } from "../brand/brand";
import { share } from "../brand/share";
import type { Bindings } from "./env";
import { liveEpisode } from "./episodes";

const SHORT = 200;
const PAGES = /^\/(?:episode\/([\w-]+)|install)$/;

/** Whether a page's link shows its own title and words when it is shared. */
export const hasPreview = (path: string) => PAGES.test(path);

interface Preview { title: string; words: string; path: string; picture?: string | null }

async function previewOf(env: Bindings, path: string): Promise<Preview | null> {
  const id = PAGES.exec(path)?.[1];
  if (!id) return { title: share.install.title, words: share.install.about, path: "/install" };
  const episode = await liveEpisode(env, id);
  return episode && { title: episode.title, words: (episode.summary || episode.description).replace(/\s+/g, " ").trim() || `From ${episode.showTitle}.`, path, picture: episode.coverUrl };
}

/**
 * A page with its title, words and picture where WhatsApp and other apps look for them when someone shares
 * the link. Those apps never run the page itself, so it has to arrive with them.
 */
export async function previewPage(request: Request, env: Bindings): Promise<Response> {
  // Asked for plainly, because a page built for one link can't be matched against a copy kept for another.
  const [page, preview] = await Promise.all([env.ASSETS.fetch(new Request(new URL("/", env.BASE_URL))), previewOf(env, new URL(request.url).pathname)]);
  if (!preview || !page.ok) return page;
  const { title, words, path, picture } = preview;
  const facts: [string, string][] = [
    ["og:site_name", brand.name], ["og:type", "website"], ["og:title", title],
    ["og:description", words.length > SHORT ? `${words.slice(0, SHORT - 1).trimEnd()}…` : words],
    ["og:url", env.BASE_URL + path], ["og:image", `${env.BASE_URL}${picture ?? "/icons/icon-512.png"}`],
  ];
  const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const response = new HTMLRewriter()
    .on("title", { element: (element) => void element.setInnerContent(`${title} · ${brand.name}`) })
    .on("head", { element: (head) => void head.append(facts.map(([name, value]) => `<meta property="${name}" content="${escape(value)}" />`).join("") + '<meta name="twitter:card" content="summary" />', { html: true }) })
    .transform(page);
  const headers = new Headers(response.headers);
  headers.delete("etag");
  headers.delete("content-length");
  return new Response(request.method === "HEAD" ? null : response.body, { headers });
}
