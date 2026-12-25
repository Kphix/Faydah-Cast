import { existsSync } from "node:fs";
import { chromium } from "playwright-core";

/** Uses the Chrome named in CHROME_PATH, or the one installed on this computer. */
export function launch() {
  const path = process.env.CHROME_PATH ?? ["/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(existsSync);
  return chromium.launch({ executablePath: path, args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=document-user-activation-required"] });
}
