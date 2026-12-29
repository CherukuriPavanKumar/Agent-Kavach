// Fixed values used by both the server and the extension.

/** The same as in package.json and the manifest. setup/package.test.ts checks that. */
export const VERSION = "2.1.0";

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** The server listens here, on 127.0.0.1 only. */
export const PORT = 47820;

/** Chrome stops an idle worker after 30 seconds, so we speak more often than that. */
export const KEEPALIVE_MS = 20 * SECOND;

/** Claude Code moves a call to the background after 2 minutes, so an approval must end sooner. */
export const APPROVAL_MS = 90 * SECOND;

/** You can look at a request for a pass for this long. The agent's calls end sooner, and it calls again. */
export const PASS_ASK_MS = 10 * MINUTE;

/** How long a pass lasts if the agent asks for no other time, and at most. */
export const PASS_MINUTES = 30;
export const MAX_PASS_MINUTES = 120;

/** After a click, the page counts as settled once it has been still this long, or after the longer time. */
export const STILL_MS = 0.5 * SECOND;
export const SETTLE_MS = 5 * SECOND;

/** The vault locks after this long without agent activity. */
export const LOCK_AFTER_MS = 30 * MINUTE;

/** "Pair again" looks for the setup command for this long. */
export const PAIR_LOOK_MS = 2 * MINUTE;

/** A pairing number works for this long, and only once. */
export const PAIR_NUMBER_MS = 2 * MINUTE;

/** PBKDF2 rounds for the vault passphrase, as OWASP currently recommends. */
export const KDF_ROUNDS = 600_000;

/** Longest part of a page sent at once. Claude Code saves results over 50,000 characters to disk. */
export const PART_CHARS = 30_000;

/** A page longer than this comes as an outline. */
export const OUTLINE_OVER_CHARS = 12_000;

/** Chrome makes this ID from the public "key" in the manifest, so it is the same on every computer. */
export const EXTENSION_ID = "nebabfhknabppbieokkimajlladfjmho";

/** The biggest backup file that is read. */
export const MAX_BACKUP_SIZE = 5_000_000;
