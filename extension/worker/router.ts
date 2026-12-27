// Decides what happens to each request from the agent. Runs them one at a time.
import type { ToolRequest, ToolResult } from "../../shared/messages.ts";
import { refuse } from "../../shared/refusals.ts";
import { checkAddress } from "./address.ts";
import { createQueue } from "./in-turn.ts";
import { prepare } from "./outgoing.ts";
import { readPage } from "./read-page.ts";
import type { ActivityRecord } from "./record.ts";
import { kavachTab, openInKavachTab } from "./tab.ts";
import type { Vault } from "./vault.ts";

/** What a tool did, before masking. The site is for your own record. */
type Done = { result: ToolResult; site: string | null };

export function createRouter(vault: Vault, record: ActivityRecord) {
  const inTurn = createQueue();

  return function handleRequest(request: ToolRequest, signal: AbortSignal): Promise<ToolResult> {
    return inTurn(async () => {
      if (signal.aborted) return refuse("cancelled"); // while it waited for its turn
      if ((await vault.state()) !== "unlocked") return refuse("locked");
      await vault.touch();

      let site: string | null = null;
      let sent: ToolResult;
      try {
        const done = await run(request, vault);
        site = done.site;
        if ((await vault.state()) !== "unlocked") return refuse("locked"); // you locked it meanwhile
        sent = await prepare(done.result, vault, request.tool === "read_page" ? request.part : undefined);
      } catch (error) {
        logPlace(error);
        sent = refuse("internal");
      }
      await record.addEntry({ time: Date.now(), tool: request.tool, site, outcome: sent.ok ? "ok" : sent.code, sent });
      return sent;
    });
  };
}

async function run(request: ToolRequest, vault: Vault): Promise<Done> {
  switch (request.tool) {
    case "open_page": {
      const address = checkAddress(request.address);
      if (!address) return { result: refuse("bad_address"), site: null };
      await openInKavachTab(address);
      const arrived = checkAddress((await kavachTab())?.url ?? "") ?? address; // it may have moved on
      return { result: { ok: true, tool: "open_page", address: arrived }, site: new URL(arrived).origin };
    }
    case "read_page": {
      const page = await readPage(vault);
      if (!page) return { result: refuse("no_page"), site: null };
      return { result: { ok: true, tool: "read_page", page }, site: new URL(page.address).origin };
    }
    case "click":
    case "fill":
      return { result: refuse("no_page"), site: null }; // these can't use a page yet
  }
}

/** Writes only where in Kavach's code an error happened. Its message could contain text from a page. */
function logPlace(error: unknown): void {
  const stack = error instanceof Error ? (error.stack ?? "") : "";
  const places = stack.split("\n").filter((line) => /^\s+at /.test(line));
  console.error(`Kavach had an internal error\n${places.join("\n")}`);
}
