// Decides what happens to each request from the agent.
import type { ToolRequest, ToolResult } from "../../shared/messages.ts";
import { refuse } from "../../shared/refusals.ts";

/** There is no vault to unlock yet, so everything is refused as locked. */
export async function handleRequest(_request: ToolRequest, _signal: AbortSignal): Promise<ToolResult> {
  return refuse("locked");
}
