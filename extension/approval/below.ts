// The words of the line above the buttons: what you haven't scrolled to yet.
const counted: Record<string, [one: string, many: string]> = {
  site: ["site", "sites"], login: ["login", "logins"], detail: ["detail", "details"], choice: ["choice", "choices"], note: ["note", "notes"], warning: ["warning", "warnings"],
};
const named: Record<string, string> = { between: "rules between sites", time: "the time", forms: "forms", messages: "messages", text: "more text" };

/** Both lists hold one kind for each thing, such as "site", in the order of the screen. */
export function belowText(seen: string[], hidden: string[]): string {
  const order = (kind: string) => (kind === "warning" ? 0 : kind === "text" ? 2 : 1); // what matters most, or says most, comes first
  const kinds = [...new Set(hidden)].sort((a, b) => order(a) - order(b));
  const parts = kinds.map((kind) => {
    const words = counted[kind];
    if (!words) return named[kind] ?? "more";
    const count = hidden.filter((one) => one === kind).length;
    return `${count} ${seen.includes(kind) ? "more " : ""}${count === 1 ? words[0] : words[1]}`;
  });
  if (parts.length === 0) return "";
  const text = parts.length > 2 ? `${parts[0]}, ${parts[1]} and more` : parts.join(" and ");
  return `${text[0]!.toUpperCase()}${text.slice(1)} below`;
}
