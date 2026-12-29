// Draws the toolbar and extension icons from the two drawings in extension/icons. Run it by hand after changing one:
// node scripts/make-icons.ts
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";

const folder = path.resolve(import.meta.dirname, "../extension/icons");
const drawings: Record<number, string> = { 16: "icon-small.svg", 32: "icon.svg", 48: "icon.svg", 128: "icon.svg" }; // the small one has less in it

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [size, drawing] of Object.entries(drawings)) {
  const svg = await readFile(path.join(folder, drawing), "utf8");
  await page.setViewportSize({ width: Number(size), height: Number(size) });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg}`);
  await writeFile(path.join(folder, `${size}.png`), await page.screenshot({ omitBackground: true }));
}
await browser.close();
