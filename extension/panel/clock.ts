// The time of day in a short form, such as 7:04, for lists of what has just happened.
const format = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export function clock(time: number): string {
  return format.formatToParts(time).filter(({ type }) => type !== "dayPeriod").map(({ value }) => value).join("").trim();
}
