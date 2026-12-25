import assert from "node:assert/strict";

/** Small words need 4.5 to 1 against what is behind them, and large words 3 to 1 (WCAG 2.2, level AA). */
const SMALL = 4.5;
const LARGE = 3;

/** Checks every word on screen against the pixels really behind it, because the background is a moving picture. */
export async function readable(page, name) {
  const words = await page.evaluate(() => {
    const top = document.querySelector("dialog[open]") ?? document.body;
    const walker = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
    const found = [];
    while (walker.nextNode()) {
      const text = walker.currentNode;
      const holder = text.parentElement;
      if (!text.data.trim() || !holder.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || holder.closest(":disabled, option, script, style")) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      const style = getComputedStyle(holder);
      const size = parseFloat(style.fontSize);
      for (const { x, y, width, height } of range.getClientRects()) {
        const isSeen = (down) => { const at = document.elementFromPoint(x + width / 2, y + height * down); return at && (holder.contains(at) || at.contains(holder)); };
        if (width < 4 || !isSeen(0.1) || !isSeen(0.9)) continue; // Off screen, or partly under the bottom bar.
        found.push({ text: text.data.trim().slice(0, 40), colour: style.color, isLarge: size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700), x, y, width, height });
      }
    }
    return found;
  });
  const hide = await page.addStyleTag({ content: "* { color: transparent !important; transition: none !important; } svg { visibility: hidden !important; }" });
  const picture = (await page.screenshot({ scale: "css" })).toString("base64");
  await hide.evaluate((element) => element.remove());
  const faint = await page.evaluate(async ({ words, picture, SMALL, LARGE }) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(picture), (char) => char.charCodeAt(0))]));
    const canvas = new OffscreenCanvas(image.width, image.height);
    const pen = canvas.getContext("2d", { willReadFrequently: true });
    pen.drawImage(image, 0, 0);
    const light = (rgb) => {
      const [red, green, blue] = [...rgb].slice(0, 3).map((part) => { const value = part / 255; return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    };
    return words.flatMap(({ text, colour, isLarge, x, y, width, height }) => {
      const ink = light(colour.match(/[\d.]+/g).map(Number));
      let worst = 21;
      for (let i = 0.5; i < 8; i++) for (const down of [0.2, 0.5, 0.8]) {
        const behind = light(pen.getImageData(Math.min(image.width - 1, Math.max(0, x + (width * i) / 8)), Math.min(image.height - 1, Math.max(0, y + height * down)), 1, 1).data);
        worst = Math.min(worst, (Math.max(ink, behind) + 0.05) / (Math.min(ink, behind) + 0.05));
      }
      return worst < (isLarge ? LARGE : SMALL) ? [`"${text}" ${worst.toFixed(2)}`] : [];
    });
  }, { words, picture, SMALL, LARGE });
  assert.ok(words.length > 0, `${name}: no words found`);
  assert.deepEqual(faint, [], `${name}: words too faint to read`);
}
