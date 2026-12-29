// Measures the contrast of all text on the panel's screens: node tests/screens/contrast.ts [part of a name]
// It compares each text's colour with every pixel that is really drawn behind it, and keeps the worst.
import type { Page } from "@playwright/test";
import { showAll, unfold } from "./show.ts";

const ENOUGH = 4.5;
type Text = { text: string; color: string; x: number; y: number; width: number; height: number };
type Found = { ratio: number; text: string; where: string };

const found: Found[] = [];
await showAll(process.argv[2] ?? "", 1, async (page, name, width) => {
  await unfold(page);
  const texts = await page.evaluate(textsOnShow);
  await page.addStyleTag({ content: "* { color: transparent !important; caret-color: transparent !important; }" });
  const picture = (await page.screenshot()).toString("base64");
  const ratios = await measure(page, picture, texts);
  found.push(...texts.map(({ text }, i) => ({ ratio: ratios[i]!, text, where: `${name}-${width}` })));
});
found.sort((a, b) => a.ratio - b.ratio);
for (const { ratio, text, where } of found.slice(0, 12)) console.log(ratio.toFixed(2), where, JSON.stringify(text.slice(0, 50)));
const bad = found.filter(({ ratio }) => ratio < ENOUGH);
console.log(`${found.length} texts measured, ${bad.length} under ${ENOUGH}`);
if (bad.length > 0) process.exitCode = 1;

function textsOnShow(): Text[] {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const all: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const parent = node.parentElement!;
    if (!node.textContent!.trim() || !parent.checkVisibility() || parent.closest(".unseen, .between, #lock, script, .more")) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const { x, y, width, height } of range.getClientRects()) all.push({ text: node.textContent!, color: getComputedStyle(parent).color, x, y, width, height });
  }
  return all.filter(({ width, height }) => width > 1 && height > 1);
}

function measure(page: Page, picture: string, texts: Text[]): Promise<number[]> {
  return page.evaluate(async ({ picture, texts }) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${picture}`)).blob());
    const canvas = new OffscreenCanvas(image.width, image.height).getContext("2d", { willReadFrequently: true })!;
    canvas.drawImage(image, 0, 0);
    const light = (rgb: ArrayLike<number>) => {
      const [r, g, b] = [0, 1, 2].map((i) => rgb[i]! / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    return texts.map(({ color, x, y, width, height }) => {
      const mine = light(color.match(/[\d.]+/g)!.map(Number));
      const { data } = canvas.getImageData(x, y, Math.max(1, width), Math.max(1, height));
      let worst = 21;
      for (let i = 0; i < data.length; i += 4) {
        const behind = light(data.subarray(i, i + 3));
        worst = Math.min(worst, (Math.max(mine, behind) + 0.05) / (Math.min(mine, behind) + 0.05));
      }
      return worst;
    });
  }, { picture, texts });
}
