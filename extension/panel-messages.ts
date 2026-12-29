// What the side panel can ask the worker, and what it gets back.
import type { PassTerms } from "../shared/messages.ts";
import type { OpenQuestion } from "./worker/approvals.ts";
import type { Place } from "./worker/hand-over.ts";
import type { LinkStatus, PairingStep } from "./worker/link.ts";
import type { Pass, Spot } from "./worker/pass-rules.ts";
import type { Receipt } from "./worker/receipt.ts";
import type { RecordEntry } from "./worker/record.ts";
import type { Detail, DetailInput, LoginInfo, LoginInput, VaultState } from "./worker/vault.ts";

export type PanelRequest =
  | { do: "opened" } // connect now if possible, then answer as for "status"
  | { do: "status" }
  | { do: "pair_again" } // look for the setup command, also if Kavach is paired already
  | { do: "answer_pairing"; id: string; yes: boolean; typed?: string } // to one step of pairing, with the number if it is asked for
  | { do: "create_vault"; passphrase: string }
  | { do: "unlock"; passphrase: string }
  | { do: "lock" }
  | { do: "delete_vault" } // when the passphrase is forgotten
  | { do: "export_vault" }
  | { do: "import_vault"; file: string; passphrase: string; replace: boolean } // whether you agreed to lose the current one
  // To the open question. A yes to a pass needs its terms, and one to a new site the details that may be typed there.
  // "forPass" says that text may move in this direction until the pass ends.
  | { do: "answer"; id: string; yes: boolean; terms?: PassTerms; spots?: Spot[]; forPass?: boolean }
  | { do: "stop_pass" }
  | { do: "continue_without_pass" } // after a pass has ended, the agent may go on under the rules for no pass
  | { do: "close_receipt" }
  | { do: "end_turn"; isDone: boolean } // your turn is over: you did it, or you refuse
  | { do: "allow_turns" } // after a refusal, the agent may ask you to take over again
  | { do: "release_tab"; id: number; forAgent: boolean } // you are done with a window: may the agent use it?
  | { do: "entries" } // list the logins and details
  | { do: "record" } // what the agent has asked for and got
  | { do: "username"; id: string } // of one login, to edit it
  | { do: "save_login"; login: LoginInput }
  | { do: "delete_login"; id: string }
  | { do: "save_detail"; detail: DetailInput }
  | { do: "delete_detail"; label: string };

/** What the vault holds, without usernames or passwords. */
export type Entries = { logins: LoginInfo[]; details: Detail[] };

export type PanelAnswer = {
  status: LinkStatus;
  vault: VaultState;
  question?: OpenQuestion; // what Kavach is asking you now
  pass?: Pass; // the current one
  stopped: boolean; // a pass has ended, or you pressed "Stop now", so the agent can't do anything
  turn?: { id: string; reason: string; places: Place[] }; // it is your turn. The reason is the agent's own words.
  turnRefused?: boolean; // you refused to take over, so the agent can't ask again
  receipt?: Receipt; // of the pass that ended last
  held?: { id: number; site: string | null }[]; // windows that are yours until you release them
  declined: boolean; // you said no to setup, so Kavach doesn't look for it by itself any more
  isNew: boolean; // no agent has ever connected
  pairing?: PairingStep; // what pairing needs from you now. It never holds the number.
  entries?: Entries;
  record?: RecordEntry[]; // oldest first
  username?: string;
  backup?: string; // the contents of the file, which are encrypted
  problem?: string; // why it couldn't be done, in words for the user
};
