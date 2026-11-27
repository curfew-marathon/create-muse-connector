import { readFile, readdir } from "node:fs/promises";
import { join, relative } from "node:path";

const forbidden = "@muse-code/sdk";

export async function findSdkReferences(root) {
  const offenders = [];
  async function scan(directory) {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules" && entry.name !== ".git") await scan(path);
      } else if (entry.isFile() && (await readFile(path, "utf8")).includes(forbidden)) {
        offenders.push(relative(root, path));
      }
    }
  }
  await scan(root);
  return offenders.sort();
}
