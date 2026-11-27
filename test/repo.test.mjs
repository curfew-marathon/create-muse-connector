import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { findSdkReferences } from "../scripts/sdk-boundary.mjs";

const root = new URL("..", import.meta.url).pathname;
const readJson = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));

test("workspace graph lists the three packages", () => {
  const out = JSON.parse(
    execFileSync("npm", ["ls", "--workspaces", "--depth=0", "--json"], { cwd: root, encoding: "utf8" }),
  );
  assert.deepEqual(Object.keys(out.dependencies ?? {}).sort(), [
    "@musekit/demo",
    "create-muse-connector",
    "muse-validate",
  ]);
});

test("strict TypeScript is on in the shared config", () => {
  assert.equal(readJson("tsconfig.base.json").compilerOptions.strict, true);
});

test("root and every package declare engines.node >=22", () => {
  for (const p of ["package.json", "packages/cli/package.json", "packages/validator/package.json", "examples/demo/package.json"]) {
    assert.equal(readJson(p).engines?.node, ">=22", p);
  }
});

test(".node-version holds an exact x.y.z version", () => {
  const v = readFileSync(join(root, ".node-version"), "utf8").trim();
  assert.match(v, /^\d+\.\d+\.\d+$/);
});

// Boundary guard from CLAUDE.md: @muse-code/sdk only allowed under e2e/.
function packageJsons(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) packageJsons(path, out);
    else if (entry === "package.json") out.push(path);
  }
  return out;
}

test("@muse-code/sdk is not a dependency outside e2e/", () => {
  const offenders = packageJsons(root).filter((p) => {
    if (p.startsWith(join(root, "e2e") + "/")) return false;
    const pkg = JSON.parse(readFileSync(p, "utf8"));
    return ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"].some(
      (k) => pkg[k] && "@muse-code/sdk" in pkg[k],
    );
  });
  assert.deepEqual(offenders, []);
});

// Regression: .tsbuildinfo used to live beside tsconfig.json and survived `rm -rf dist`,
// so `tsc -b` skipped emit and package tests silently vanished.
test("build emits dist for every package (build info lives inside dist)", () => {
  for (const d of ["packages/cli", "packages/validator", "examples/demo"]) {
    readFileSync(join(root, d, "dist/index.js"), "utf8");
    assert.equal(readJson(`${d}/tsconfig.json`).compilerOptions.tsBuildInfoFile, "dist/.tsbuildinfo", d);
  }
});

test("@muse-code/sdk stays out of runtime source, the template, and the bundled validator", async () => {
  for (const directory of [
    "examples/demo/src", "packages/cli/src", "packages/validator/src",
    "packages/cli/dist/template", "packages/cli/dist/validator",
  ]) {
    assert.deepEqual(await findSdkReferences(join(root, directory)), [], directory);
  }
});

test("the source guard detects a forbidden import in an ordinary runtime file", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "musekit-boundary-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, "connector.ts"), 'import "@muse-code/sdk";\n');
  assert.deepEqual(await findSdkReferences(directory), ["connector.ts"]);
});
