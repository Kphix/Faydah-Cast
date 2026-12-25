// Asks search engines to leave a built copy of the app out of their results.
import { readFile, writeFile } from "node:fs/promises";

const file = `${process.argv[2]}/_headers`;
const headers = await readFile(file, "utf8");
await writeFile(file, headers.replace(/^\/\*\n/, "/*\n  X-Robots-Tag: noindex, nofollow\n"));
