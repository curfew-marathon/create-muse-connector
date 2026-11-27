import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { test } from "node:test";
import { findSdkReferences } from "../scripts/sdk-boundary.mjs";

const exec = promisify(execFile);
const root = fileURLToPath(new URL("../", import.meta.url));
const cli = join(root, "packages/cli/dist/cli.js");
const npm = (args, options) => exec("npm", args, { timeout: 120_000, ...options });
const json = async (file) => JSON.parse(await readFile(file, "utf8"));

async function freePort() {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address();
  await new Promise((resolve, reject) => probe.close((error) => error ? reject(error) : resolve()));
  return port;
}

test("the scaffolder supports named non-interactive no-install generation and protects existing files", { timeout: 40_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "musekit-no-install-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const target = join(directory, "with spaces");
  const args = [cli, "--dir", target, "--name", "custom-connector", "--no-install", "--template", "read-only", "--yes"];
  await exec(process.execPath, args);
  assert.equal((await json(join(target, "package.json"))).name, "custom-connector");
  assert.doesNotMatch(await readFile(join(target, "README.md"), "utf8"), /\{\{[^}]+\}\}/);
  assert.ok(!(await readdir(target)).includes("node_modules"));
  await assert.rejects(exec(process.execPath, args), /Destination is not empty/);
  await assert.rejects(exec(process.execPath, [cli, "--template", "unknown"]), /Available template: read-only/);
  assert.equal((await json(join(target, "package.json"))).name, "custom-connector");
});

test("the packed CLI scaffolds, installs, tests and validates a standalone connector", { timeout: 150_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "musekit-pack-"));
  let server;
  let exited;
  try {
    const { stdout } = await npm(["pack", "--ignore-scripts", "--json", "--pack-destination", directory], {
      cwd: join(root, "packages/cli"),
    });
    const [pack] = JSON.parse(stdout);
    for (const { path } of pack.files) {
      assert.doesNotMatch(path, /(?:\.test\.|\.tsbuildinfo|\.map$|^src\/)/);
    }
    const tarball = join(directory, pack.filename);
    const runBin = (bin, args, options) => npm(
      ["exec", "--yes", "--package", tarball, "--", bin, ...args],
      { cwd: directory, ...options },
    );

    const started = Date.now();
    await runBin("create-muse-connector", ["generated", "--yes"]);
    const cwd = join(directory, "generated");
    await mkdir(join(cwd, "test", "custom"));
    await writeFile(join(cwd, "test/custom/discovery.test.mjs"), `
      import { test } from "node:test";
      test("runs the newly added connector test", () => {});
    `);
    // Run the generated tests as a fresh invocation outside this test runner's context.
    const testEnv = { ...process.env };
    delete testEnv.NODE_TEST_CONTEXT;
    const { stdout: testOutput } = await npm(["test"], { cwd, env: testEnv });
    assert.match(testOutput, /runs the newly added connector test/);
    assert.match(testOutput, /public assets resolve and the MCP endpoint requires authorization/);
    const seconds = (Date.now() - started) / 1000;
    assert.ok(seconds < 120, `Scaffold, install and test took ${seconds}s`);
    t.diagnostic(`Scaffold, install and test took ${seconds.toFixed(1)}s${seconds >= 60 ? " (above 60s target)" : ""}`);

    assert.deepEqual(await findSdkReferences(cwd), []);
    const manifest = await json(join(cwd, "package.json"));
    const lock = await json(join(cwd, "package-lock.json"));
    assert.equal(manifest.engines.node, ">=22");
    for (const [dependency, version] of Object.entries({ ...manifest.dependencies, ...manifest.devDependencies })) {
      assert.match(version, /^\d+\.\d+\.\d+/);
      assert.equal(lock.packages[`node_modules/${dependency}`].version, version);
    }
    assert.match(await readFile(join(cwd, ".env.example"), "utf8"), /^PUBLIC_BASE_URL=.*\n[\s\S]*^DEMO_REDIRECT_URIS=/m);

    const port = await freePort();
    const base = `http://127.0.0.1:${port}`;
    const env = { ...process.env, NODE_ENV: "development", HOST: "127.0.0.1", PORT: String(port), PUBLIC_BASE_URL: base, DEMO_CLIENT_SECRET: "scaffold-test-secret" };
    // Exercise the server's compiled entry point directly so teardown owns its process.
    server = spawn(process.execPath, ["dist/main.js"], { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    exited = once(server, "exit");
    let output = "";
    server.stdout.on("data", (data) => output += data);
    server.stderr.on("data", (data) => output += data);
    for (let attempt = 0; attempt < 100 && !output.includes("demo connector:"); attempt++) {
      assert.equal(server.exitCode, null, output);
      await delay(50);
    }
    assert.match(output, /demo connector:/);

    const readme = await readFile(join(cwd, "README.md"), "utf8");
    const command = /## Validate the connector[\s\S]*?```sh\n([\s\S]*?)\n```/.exec(readme)?.[1];
    assert.ok(command, "generated README validation command");
    const validateFromReadme = command.replaceAll("http://127.0.0.1:3000", base);
    const readmeEnv = { ...env, MUSE_CLI_PACKAGE: tarball };
    const { stdout: validation } = await exec("sh", ["-c", `${validateFromReadme} --json`], { cwd, env: readmeEnv });
    assert.deepEqual(JSON.parse(validation).summary, { pass: 12, warn: 1, fail: 0, skip: 0 });

    // A sentinel detects accidental validator invocation even when token acquisition fails.
    const guardCommand = `npx() { printf '%s\n' 'validator was invoked'; }; ${validateFromReadme}`;
    const failBeforeValidator = (error) => {
      assert.equal(error.code, 1);
      assert.doesNotMatch(error.stdout, /validator was invoked/);
      return true;
    };
    await assert.rejects(
      exec("sh", ["-c", guardCommand], { cwd, env: { ...readmeEnv, DEMO_CLIENT_SECRET: "invalid" } }),
      (error) => {
        assert.match(error.stderr, /invalid_client/);
        return failBeforeValidator(error);
      },
    );
    await assert.rejects(exec("sh", ["-c", `npm() { :; }; ${guardCommand}`], { cwd, env: readmeEnv }), failBeforeValidator);

    const { stdout: report } = await npm(["run", "-s", "demo:report"], { cwd, env });
    assert.equal(JSON.parse(report).needsAttention[0].invoiceId, "INV-1042");
  } finally {
    if (server && server.exitCode === null && server.signalCode === null) server.kill();
    if (exited) await exited;
    await rm(directory, { recursive: true, force: true });
  }
});
