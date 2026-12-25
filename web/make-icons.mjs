// Draws the app icons phones need from brand/icon.svg.
import { copyFile, readFile } from "node:fs/promises";
import { launch } from "../e2e/browser.mjs";

const folder = new URL("./public/icons/", import.meta.url);
const source = new URL("../brand/icon.svg", import.meta.url);
const svg = await readFile(source, "utf8");
await copyFile(source, new URL("icon.svg", folder));
const browser = await launch();
for (const size of [180, 192, 512]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg}`);
  await page.screenshot({ path: new URL(`icon-${size}.png`, folder).pathname });
}
await browser.close();
