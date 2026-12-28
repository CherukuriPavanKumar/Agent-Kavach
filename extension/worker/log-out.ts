// Recognises a button or link that logs you out. A site that has one knows who you are.
import { readings } from "./danger.ts";

const LOG_OUT = /(?<![\p{L}\p{N}])(?:log[\s-]*(?:out|off)|sign[\s-]*out)(?![\p{L}\p{N}])/iu;

export function isLogOut(label: string): boolean {
  return readings(label).some((text) => LOG_OUT.test(text));
}
