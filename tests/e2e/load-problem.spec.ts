// Pages that can't be loaded. The agent must hear why, and not be sent in a circle.
import { test, expect } from "@playwright/test";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { refuse } from "../../shared/refusals.ts";
import { approvalWindow, press, shareKavach } from "./shared.ts";

const shared = shareKavach();
const { open, read, click, enter, fill } = shared;
const openPage = (address: string) => shared.agent.call("open_page", { address });
const readAgain = () => shared.agent.call("read_page");

/** A site with a certificate that it made itself, as nobody should trust. */
async function startUnsafeSite() {
  const dir = await mkdtemp(path.join(tmpdir(), "kavach-cert-"));
  const [key, cert] = [path.join(dir, "key.pem"), path.join(dir, "cert.pem")];
  await promisify(execFile)("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "1", "-subj", "/CN=localhost"]);
  const server = createServer({ key: await readFile(key), cert: await readFile(cert) }, (_, response) => response.end("Hello"));
  await rm(dir, { recursive: true });
  await once(server.listen(0, "127.0.0.1"), "listening");
  return { address: `https://localhost:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}

test("open_page says why a page could not be loaded, and read_page says the same", async () => {
  const unsafe = await startUnsafeSite();
  try {
    for (const [address, why] of [
      [`${shared.site.down}/account?token=abc123`, "site_unreachable"],
      [`${shared.site.home}/sent-to-down`, "site_unreachable"], // the site itself answers, but sends you on
      ["http://shop.invalid/priya?token=abc123", "address_not_found"],
      [`${unsafe.address}/?token=abc123`, "unsafe_site"],
    ] as const) {
      const started = Date.now();
      expect(await openPage(address), address).toEqual(refuse(why));
      expect(await readAgain(), address).toEqual(refuse(why));
      expect(Date.now() - started).toBeLessThan(5000);
    }
  } finally {
    unsafe.close();
  }
  expect(shared.agent.rawOutput()).not.toMatch(/abc123|priya/); // nothing from an address
  expect(shared.agent.stderr()).not.toMatch(/abc123|priya|localhost|invalid/);
  expect((await open("/orders")).title).toBe("Orders"); // the next page isn't blamed for it
});

test("a site that never answers is too slow", async () => {
  test.setTimeout(60_000);
  expect(await openPage(`${shared.site.home}/never-answers?token=abc123`)).toEqual(refuse("too_slow"));
  expect(await readAgain()).toEqual(refuse("too_slow"));
  expect(shared.agent.rawOutput()).not.toContain("abc123");
});

test("a page that was cut off halfway didn't finish loading, and nobody guesses about a message box", async () => {
  expect(await openPage(`${shared.site.home}/cut-off`)).toEqual(refuse("cut_off"));
  expect(await readAgain()).toEqual(refuse("cut_off"));
  await open("/leads-nowhere");
  expect(await click("Cut off")).toEqual(refuse("cut_off"));

  await shared.kavach.stopWorker(); // then it has to find out again
  await expect((await shared.kavach.openPanel()).locator("#status")).toHaveText("Connected");
  expect(await readAgain()).toEqual(refuse("cut_off"));
});

test("a download or an empty answer opens no page, and the agent hears which page it is still on", async () => {
  expect(await openPage(`${shared.site.home}/download`)).toEqual(refuse("nothing_opened")); // it had no page yet
  const before = (await openPage(`${shared.site.home}/leads-nowhere?email=priya.sharma@example.com`)) as { address: string };
  const stillThere = { ...refuse("nothing_opened"), stillOn: before.address };
  expect(before.address).toContain("/leads-nowhere");

  const started = Date.now();
  expect(await openPage(`${shared.site.home}/download?token=abc123`)).toEqual(stillThere);
  expect(await openPage(`${shared.site.home}/empty-answer?token=abc123`)).toEqual(stillThere);
  expect(Date.now() - started).toBeLessThan(5000);

  expect((await read()).title).toBe("Leads nowhere"); // it can go on there
  expect(await click("Bill")).toEqual(stillThere);
  await read();
  await fill({ "Find here": "kettle" });
  expect(await enter("Find here")).toEqual(stillThere);
  expect(shared.agent.rawOutput()).not.toMatch(/abc123|priya\.sharma/);
});

test("after a new tab in which no page opened, the agent goes on in the page it came from", async () => {
  const { address } = await open("/leads-nowhere");
  for (const link of ["Bill in a new tab", "Empty in a new tab"]) {
    expect(await click(link), link).toEqual({ ...refuse("nothing_opened"), stillOn: address });
    expect((await read()).title).toBe("Leads nowhere");
  }
});

test("the reason is still known after the worker has stopped", async () => {
  await openPage(shared.site.down);
  await shared.kavach.stopWorker();
  const panel = await shared.kavach.openPanel(); // wakes it at once
  await expect(panel.locator("#status")).toHaveText("Connected");
  expect(await readAgain()).toEqual(refuse("site_unreachable"));
});

test("a click or Enter that leads to a page that can't be loaded", async () => {
  await open("/leads-nowhere");
  expect(await click("Down")).toEqual(refuse("site_unreachable"));
  expect(await readAgain()).toEqual(refuse("site_unreachable"));

  await open("/leads-nowhere");
  await fill({ Search: "kettle" });
  expect(await enter("Search")).toEqual(refuse("site_unreachable"));

  await open("/leads-nowhere");
  const form = click("Continue");
  await press(await approvalWindow(shared.kavach), "Yes");
  expect(await form).toEqual(refuse("site_unreachable"));
  const panel = await shared.kavach.openPanel();
  const row = panel.locator("#record > li").first();
  await expect(row.locator(".outcome")).toHaveText("site_unreachable");
  await expect(row).toContainText("you said yes");
  expect(shared.agent.rawOutput()).not.toContain("abc123");
});

test("after a new tab that can't be loaded, the agent goes on in the page it came from", async () => {
  await open("/leads-nowhere");
  expect(await click("Down in a new tab")).toEqual(refuse("site_unreachable"));
  expect(await read()).toMatchObject({ title: "Leads nowhere", tabs: [{ current: true }, { current: false }] });
});

test("a click that leads to a site that never answers", async () => {
  test.setTimeout(60_000);
  await open("/leads-nowhere");
  expect(await click("Too slow")).toEqual(refuse("too_slow"));
});
