// Decides what happens to each request from the agent. Runs them one at a time.
import type { ToolRequest, ToolResult } from "../../shared/messages.ts";
import { refuse } from "../../shared/refusals.ts";
import type { Border } from "./border.ts";
import { click } from "./click.ts";
import { pressEnter } from "./enter.ts";
import { fill } from "./fill.ts";
import { handOver, noteOutcome } from "./hand-over.ts";
import type { Handoff } from "./handoff.ts";
import { createQueue } from "./in-turn.ts";
import { openPage, switchTab } from "./navigate.ts";
import { maskOptions, prepare } from "./outgoing.ts";
import type { PassLog } from "./pass-log.ts";
import type { PassKeeper } from "./pass.ts";
import { read } from "./read-page.ts";
import type { ActivityRecord, Done, RecordEntry } from "./record.ts";
import { isPassWaiting, requestPass } from "./request-pass.ts";
import { whyNotAnswering } from "./load-problem.ts";
import { NotAnswering } from "./tab.ts";
import { sitesInFrames } from "./sandbox.ts";
import type { Turn } from "./turn.ts";
import type { Vault } from "./vault.ts";

const MAX_BUTTON = 200; // characters kept in the record and the log, so that a page can't fill them

export function createRouter(vault: Vault, record: ActivityRecord, pass: PassKeeper, passLog: PassLog, border: Border, handoff: Handoff) {
  const inTurn = createQueue();

  async function perform(request: ToolRequest, signal: AbortSignal): Promise<{ entry: RecordEntry; did: boolean }> {
    let about: Omit<Done, "result" | "loggedIn" | "did"> = { site: null };
    let did = false;
    let sent: ToolResult;
    const turn: Turn = { vault, pass, border, handoff, signal, asked: [] };
    try {
      const { result, loggedIn, did: itDid = false, ...rest } = await run(request, turn);
      did = itDid;
      if (result.ok && result.tool === "read_page") rest.frames = sitesInFrames(result.page); // before masking, which can hide a name
      const { button, site } = rest;
      // The words on a button come from the page, so they are masked before they are kept.
      if (button !== undefined) rest.button = (await maskOptions([button], site ?? "", vault))[0]!.slice(0, MAX_BUTTON);
      about = rest;
      sent = await prepare(result, vault, border, request.tool === "read_page" ? request : undefined, loggedIn);
    } catch (error) {
      if (!(error instanceof NotAnswering)) logPlace(error);
      sent = refuse(error instanceof NotAnswering ? await whyNotAnswering() : "internal");
    }
    const asked = turn.asked.length > 0 ? turn.asked : undefined;
    return { entry: { time: Date.now(), tool: request.tool, asked, ...about, outcome: sent.ok ? "ok" : sent.code, sent }, did };
  }

  return {
    handleRequest(request: ToolRequest, signal: AbortSignal): Promise<ToolResult> {
      return inTurn(async () => {
        if (signal.aborted) return refuse("cancelled"); // while it waited for its turn
        const untilLock = vault.untilLock(); // before the check, so that no lock is missed
        if ((await vault.state()) !== "unlocked") return refuse("locked");
        await vault.touch();
        const passBefore = await pass.current(); // before the next line, because it can end one whose time is up
        const untilEnd = pass.untilEnd();
        const { entry, did } = await perform(request, AbortSignal.any([signal, untilLock, untilEnd]));
        // The agent mustn't take something for undone that may have happened, or it could pay twice.
        const ended = did ? "stopped_midway" : "pass_ended";
        if (untilEnd.aborted) Object.assign(entry, { outcome: ended, sent: refuse(ended) });
        if (!untilLock.aborted) {
          const inPass = passBefore ?? (await pass.current()); // it may have begun with this request
          if (inPass && !(await passLog.add(entry, inPass.id))) await pass.end("full"); // nothing may happen without a log
          await record.addEntry(entry);
        }
        if (!untilLock.aborted) return entry.sent;
        // Locking made Kavach forget which passwords to hide, so this result can't be trusted, even if you have
        // unlocked again. What the request has remembered since then goes too.
        await vault.forget();
        return refuse(did ? "stopped_midway" : "locked");
      });
    },

    /** A new agent session gets nothing from the last one. Waits until the last one's request has ended. */
    startSession(forget: () => Promise<void>): Promise<void> {
      return inTurn(forget);
    },
  };
}

async function run(request: ToolRequest, turn: Turn): Promise<Done> {
  if (await turn.handoff.current()) {
    return request.tool === "hand_over" ? handOver(request.reason, turn) : { result: refuse("user_turn"), site: null };
  }
  if (request.tool !== "hand_over") await noteOutcome(turn); // it has gone on without asking how your turn ended
  if (request.tool !== "request_pass") {
    if (isPassWaiting()) return { result: refuse("pass_waiting"), site: null };
    if (await turn.pass.isStopped()) return { result: refuse("pass_ended"), site: null };
  }
  switch (request.tool) {
    case "open_page":
      return openPage(request.address, turn);
    case "read_page":
      return read(turn);
    case "click":
      return click(request.id, turn);
    case "press_enter":
      return pressEnter(request.id, turn);
    case "fill":
      return fill(request, turn);
    case "switch_tab":
      return switchTab(request.id, turn);
    case "request_pass":
      return { result: await requestPass(request, turn), site: null };
    case "hand_over":
      return handOver(request.reason, turn);
  }
}

/** Writes only where in Kavach's code an error happened. Its message could contain text from a page. */
function logPlace(error: unknown): void {
  const stack = error instanceof Error ? (error.stack ?? "") : "";
  const places = stack.split("\n").filter((line) => /^\s+at /.test(line));
  console.error(`Kavach had an internal error\n${places.join("\n")}`);
}
