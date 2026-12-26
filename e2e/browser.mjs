import { existsSync } from "node:fs";
import { chromium } from "playwright-core";

/** Uses the Chrome named in CHROME_PATH, or the one installed on this computer. */
export function launch() {
  const path = process.env.CHROME_PATH ?? ["/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(existsSync);
  return chromium.launch({ executablePath: path, args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=document-user-activation-required"] });
}

/** Turns down the walkthrough as someone finishes signing up, so it doesn't stand in front of the other steps. */
export const withoutTour = (context) => context.route("**/api/me/finish", async (route) => {
  const answer = await route.fetch();
  const { origin } = new URL(route.request().url());
  await context.request.put(`${origin}/api/me/tour`, { data: { again: false }, headers: { origin } });
  await route.fulfill({ response: answer });
});
