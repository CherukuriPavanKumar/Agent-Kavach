// Decides what happens to each request from the agent.
import type { ToolRequest, ToolResult } from "../../shared/messages.ts";
import { refuse } from "../../shared/refusals.ts";
import type { Vault } from "./vault.ts";

export function createRouter(vault: Vault) {
  return async function handleRequest(_request: ToolRequest, _signal: AbortSignal): Promise<ToolResult> {
    if ((await vault.state()) !== "unlocked") return refuse("locked");
    await vault.touch();
    return refuse("no_page"); // no tool can open a page yet
  };
}
