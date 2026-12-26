// What the side panel can ask the worker, and what it gets back.
import type { LinkStatus } from "./worker/link.ts";

export type PanelRequest =
  | { do: "opened" } // connect now if possible, then answer as for "status"
  | { do: "status" }
  | { do: "pair" }; // make a new pairing code

export type PanelAnswer = { status: LinkStatus; code?: string };
