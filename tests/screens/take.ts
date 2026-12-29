// Photographs the panel's screens with made-up data: node tests/screens/take.ts <folder> [part of a name]
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { showAll, unfold } from "./show.ts";

const [out = "docs/screens", only = ""] = process.argv.slice(2);
await mkdir(out, { recursive: true });
await showAll(only, 2, async (page, name, width) => {
  await page.screenshot({ path: path.join(out, `${name}-${width}.png`) });
  const more = await unfold(page);
  if (more > 0) await page.screenshot({ path: path.join(out, `${name}-${width}-all.png`) }); // with what is below the fold
  console.log(name, width, more > 0 ? `scrolls by ${more}` : "fits");
});
