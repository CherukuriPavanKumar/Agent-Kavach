// Decides what happens to each request from the agent. Runs them one at a time.
import type { ToolRequest, ToolResult } from "../../shared/messages.ts";
import { refuse } from "../../shared/refusals.ts";
import { checkAddress } from "./address.ts";
import { createQueue } from "./in-turn.ts";
import { openInKavachTab } from "./tab.ts";
import type { Vault } from "./vault.ts";

export function createRouter(vault: Vault) {
  const inTurn = createQueue();

  return function handleRequest(request: ToolRequest, signal: AbortSignal): Promise<ToolResult> {
    return inTurn(async () => {
      if (signal.aborted) return refuse("cancelled"); // while it waited for its turn
      if ((await vault.state()) !== "unlocked") return refuse("locked");
      await vault.touch();
      return run(request);
    });
  };
}

async function run(request: ToolRequest): Promise<ToolResult> {
  switch (request.tool) {
    case "open_page": {
      const address = checkAddress(request.address);
      if (!address) return refuse("bad_address");
      await openInKavachTab(address);
      // This is the address the agent gave. The site may have moved on to another one,
      // but that could hold something private, so only read_page gives it, masked.
      return { ok: true, tool: "open_page", address };
    }
    case "read_page":
    case "click":
    case "fill":
      return refuse("no_page"); // these can't use a page yet
  }
}
