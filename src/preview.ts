import { brand } from "../brand/brand";
import type { Bindings } from "./env";
import { liveEpisode } from "./episodes";

const SHORT = 200;

/**
 * An episode's page, with its title, words and picture where WhatsApp and other apps look for them when
 * someone shares the link. Those apps never run the page itself, so it has to arrive with them.
 */
export async function episodePage(request: Request, env: Bindings, id: string): Promise<Response> {
  // Asked for plainly, because a page built for one episode can't be matched against a copy kept for another.
  const [page, episode] = await Promise.all([env.ASSETS.fetch(new Request(new URL("/", env.BASE_URL))), liveEpisode(env, id)]);
  if (!episode || !page.ok) return page;
  const words = (episode.summary || episode.description).replace(/\s+/g, " ").trim() || `From ${episode.showTitle}.`;
  const facts: [string, string][] = [
    ["og:site_name", brand.name], ["og:type", "website"], ["og:title", episode.title],
    ["og:description", words.length > SHORT ? `${words.slice(0, SHORT - 1).trimEnd()}…` : words],
    ["og:url", `${env.BASE_URL}/episode/${id}`], ["og:image", `${env.BASE_URL}${episode.coverUrl ?? "/icons/icon-512.png"}`],
  ];
  const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const response = new HTMLRewriter()
    .on("title", { element: (title) => void title.setInnerContent(`${episode.title} · ${brand.name}`) })
    .on("head", { element: (head) => void head.append(facts.map(([name, value]) => `<meta property="${name}" content="${escape(value)}" />`).join("") + '<meta name="twitter:card" content="summary" />', { html: true }) })
    .transform(page);
  const headers = new Headers(response.headers);
  headers.delete("etag");
  headers.delete("content-length");
  return new Response(request.method === "HEAD" ? null : response.body, { headers });
}
