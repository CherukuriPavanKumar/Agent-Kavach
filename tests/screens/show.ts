// Opens the real panel in an ordinary page, with fixed answers instead of Kavach's worker.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, type Page } from "@playwright/test";
import { buildExtension } from "../../scripts/build-extension.ts";
import { samples, sampleEntries, type Sample } from "./samples.ts";

const HOME = "http://kavach.test/";
const types: Record<string, string> = { html: "text/html", css: "text/css", js: "text/javascript", svg: "image/svg+xml", woff2: "font/woff2" };

type Work = (page: Page, name: string, width: number) => Promise<void>;

/** Shows every sample whose name has "only" in it, at both widths. */
export async function showAll(only: string, scale: number, work: Work): Promise<void> {
  const built = await mkdtemp(path.join(tmpdir(), "kavach-screens-"));
  await buildExtension({ out: built });
  const browser = await chromium.launch();
  const jobs = Object.entries(samples).filter(([name]) => name.includes(only)).flatMap(([name, sample]) => [400, 320].map((width) => async () => {
    const page = await browser.newPage({ viewport: { width, height: 640 }, reducedMotion: "reduce", locale: "en-US", deviceScaleFactor: scale });
    await show(page, sample, built);
    await work(page, name, width);
    await page.close();
  }));
  // Each page mostly waits, so six at once don't slow each other down.
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) await job();
  }));
  await browser.close();
  await rm(built, { recursive: true });
}

async function show(page: Page, { answer, record, entries, press = [], open, windowHeight, silent, waitMs = 0 }: Sample, built: string): Promise<void> {
  await page.route("**/*", async (route) => {
    const file = new URL(route.request().url()).pathname;
    await route.fulfill({ body: await readFile(path.join(built, file)), contentType: types[file.split(".").at(-1)!] });
  });
  await page.addInitScript(({ answer, record, entries, silent }) => {
    const nothing = { addListener() {} };
    const { problem, ...status } = answer;
    let answers = 0;
    const sendMessage = async (request: { do: string }) => {
      if (silent === "always" || (silent === "later" && ++answers > 4)) throw new Error("No answer");
      const isRefused = ["create_vault", "unlock", "save_login"].includes(request.do);
      return { ...status, record, entries, ...(isRefused && { problem: problem ?? "A login's name has only small letters, digits and hyphens." }) };
    };
    Object.assign(globalThis, { chrome: { runtime: { sendMessage }, storage: { local: { onChanged: nothing }, session: { onChanged: nothing } } } });
  }, { answer, record: record ?? [], entries: entries ?? sampleEntries, silent });
  if (windowHeight) await page.setViewportSize({ width: page.viewportSize()!.width, height: windowHeight });
  await page.goto(`${HOME}${windowHeight ? "approval/approval.html" : "panel/panel.html"}`);
  await page.waitForFunction(() => document.querySelector("#state")!.textContent !== "");
  for (const button of press) {
    if (button === "fill") await fillIn(page);
    else await page.getByRole("button", { name: button, exact: true }).click();
  }
  if (open) await page.locator(open).click();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(silent === "later" ? 4500 : Math.max(900, waitMs)); // the buttons that wait for you to read are on by now
}

/** Types something in every field that is on show. */
async function fillIn(page: Page): Promise<void> {
  for (const field of await page.locator("input:visible, textarea:visible").all()) await field.fill("Example words");
}

/** Makes the page as tall as what is in it. Gives how much was below the fold. */
export async function unfold(page: Page): Promise<number> {
  const more = await page.evaluate(() => {
    const main = document.querySelector("main:not([hidden])")!;
    return main.scrollHeight - main.clientHeight;
  });
  if (more > 0) {
    await page.setViewportSize({ width: page.viewportSize()!.width, height: page.viewportSize()!.height + more + 70 });
    await page.waitForTimeout(200); // the card gets its full size back
  }
  return more;
}
