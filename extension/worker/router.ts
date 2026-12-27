// Decides what happens to each request from the agent. Runs them one at a time.
import type { ToolRequest, ToolResult } from "../../shared/messages.ts";
import { refuse } from "../../shared/refusals.ts";
import { checkAddress } from "./address.ts";
import { click } from "./click.ts";
import { pressEnter } from "./enter.ts";
import { fill } from "./fill.ts";
import { createQueue } from "./in-turn.ts";
import { prepare } from "./outgoing.ts";
import type { PassKeeper } from "./pass.ts";
import { readPage } from "./read-page.ts";
import type { ActivityRecord, Done, RecordEntry } from "./record.ts";
import { isPassWaiting, requestPass } from "./request-pass.ts";
import { NotAnswering, openInKavachTab } from "./tab.ts";
import { kavachTab, useTab } from "./tabs.ts";
import type { Turn } from "./turn.ts";
import type { Vault } from "./vault.ts";

export function createRouter(vault: Vault, record: ActivityRecord, pass: PassKeeper) {
  const inTurn = createQueue();

  async function perform(request: ToolRequest, signal: AbortSignal): Promise<RecordEntry> {
    let about: Omit<Done, "result"> = { site: null };
    let sent: ToolResult;
    const turn: Turn = { vault, pass, signal, asked: [] };
    try {
      const { result, ...rest } = await run(request, turn);
      about = rest;
      sent = await prepare(result, vault, request.tool === "read_page" ? request.part : undefined);
    } catch (error) {
      if (!(error instanceof NotAnswering)) logPlace(error);
      sent = refuse(error instanceof NotAnswering ? "not_answering" : "internal");
    }
    const approval = turn.asked.at(-1)?.answer;
    return { time: Date.now(), tool: request.tool, approval, ...about, outcome: sent.ok ? "ok" : sent.code, sent };
  }

  return {
    handleRequest(request: ToolRequest, signal: AbortSignal): Promise<ToolResult> {
      return inTurn(async () => {
        if (signal.aborted) return refuse("cancelled"); // while it waited for its turn
        const untilLock = vault.untilLock(); // before the check, so that no lock is missed
        if ((await vault.state()) !== "unlocked") return refuse("locked");
        await vault.touch();
        const entry = await perform(request, AbortSignal.any([signal, untilLock]));
        if (!untilLock.aborted) await record.addEntry(entry);
        if (!untilLock.aborted) return entry.sent;
        // Locking made Kavach forget which passwords to hide, so this result can't be trusted, even if you have
        // unlocked again. What the request has remembered since then goes too.
        await vault.forget();
        return refuse("locked");
      });
    },

    /** A new agent session gets nothing from the last one. Waits until the last one's request has ended. */
    startSession(forget: () => Promise<void>): Promise<void> {
      return inTurn(forget);
    },
  };
}

async function run(request: ToolRequest, turn: Turn): Promise<Done> {
  const { vault, signal } = turn;
  if (request.tool !== "request_pass" && isPassWaiting()) return { result: refuse("pass_waiting"), site: null };
  switch (request.tool) {
    case "request_pass": {
      const { tool, ...wanted } = request;
      return { result: await requestPass(wanted, turn), site: null };
    }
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
      return click(request.id, vault, signal);
    case "switch_tab": {
      const tab = await useTab(request.id);
      if (!tab) return { result: refuse("no_such_tab"), site: null };
      const address = tab.url ?? ""; // Chrome only tells it for web pages
      return { result: { ok: true, tool: "switch_tab", address }, site: address ? new URL(address).origin : null };
    }
    case "press_enter":
      return pressEnter(request.id, vault, signal);
    case "fill":
      return fill(request, vault, signal);
  }
}

/** Writes only where in Kavach's code an error happened. Its message could contain text from a page. */
function logPlace(error: unknown): void {
  const stack = error instanceof Error ? (error.stack ?? "") : "";
  const places = stack.split("\n").filter((line) => /^\s+at /.test(line));
  console.error(`Kavach had an internal error\n${places.join("\n")}`);
}
