// What a new user needs to know, in the terminal and in the panel: the steps, the command and the first thing to try.
import { VERSION } from "./config.ts";

/** The four steps. Setup shows the first three in the terminal. The panel shows the last two, and Kavach's welcome page ends the second. */
export const STEPS = { install: "Install", add: "Add Kavach to your browser", connect: "Connect", passphrase: "Choose a passphrase" };

/** Such as "Step 2 of 4". */
export function stepNumber(step: keyof typeof STEPS): string {
  const names = Object.keys(STEPS);
  return `Step ${names.indexOf(step) + 1} of ${names.length}`;
}

/**
 * The one command. Its address has the version in it, because npx keeps what it has once got from an address.
 * npm 12 only gets a package from a web address if it is told to: "root" allows this one, and none that it might ask for.
 */
export const SETUP_COMMAND =
  `npx --yes --allow-remote=root https://github.com/CherukuriPavanKumar/Agent-Kavach/releases/download/v${VERSION}/agent-kavach-${VERSION}.tgz setup`;

/** Reads one public page, so nothing can go wrong with it. */
export const EXAMPLE = "Open https://example.com with Kavach and tell me the heading";
