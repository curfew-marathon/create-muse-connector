// Runs every compiled *.test.js plus root test/*.test.mjs.
// Collect compiled package tests and root integration tests without scanning source or dependencies.
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const root = new URL("..", import.meta.url).pathname;
const files = [];

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.test\.(js|mjs)$/.test(entry) && !path.slice(root.length).split("/").includes("src")) files.push(path);
  }
}

for (const dir of ["packages", "examples", "e2e", "test"]) {
  try { walk(join(root, dir)); } catch (e) { if (e.code !== "ENOENT") throw e; }
}

if (files.length === 0) {
  console.error("no test files found");
  process.exit(1);
}
const result = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit" });
process.exit(result.status ?? 1);
