// Groups of checkboxes, for what you can take out before you say yes.
import { element, textNodes } from "../panel/element.ts";

/** The value is what is approved. The text beside it is for you. */
export function checkbox(value: string, isOn: boolean, text: string): HTMLLabelElement {
  const box = element("input");
  box.type = "checkbox";
  box.value = value;
  box.checked = isOn;
  return element("label", "", box, document.createTextNode(" "), element("span", "", ...textNodes(text)));
}

export function isTicked(label: HTMLLabelElement): boolean {
  return label.querySelector("input")!.checked;
}

export function ticked(labels: HTMLLabelElement[]): string[] {
  return labels.filter(isTicked).map((label) => label.querySelector("input")!.value);
}

export function group(title: string, ...inside: Node[]): HTMLFieldSetElement {
  return element("fieldset", "", element("legend", title), ...inside);
}
