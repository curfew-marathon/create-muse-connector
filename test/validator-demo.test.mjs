// Black-box integration: the built validator CLI against the real demo server, as separate processes.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { execFile, spawn } from "node:child_process";
import { createServer } from "node:net";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const cli = join(root, "packages/validator/dist/cli.js");
const { linkAccount } = await import(join(root, "examples/demo/dist/flow-client.js"));

let server;
let base;
let token;

const freePort = () =>
  new Promise((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

const validator = (args) =>
  new Promise((resolve) => {
    execFile(process.execPath, [cli, ...args], { env: { PATH: process.env.PATH } }, (error, stdout, stderr) =>
      resolve({ code: error ? error.code : 0, stdout, stderr }),
    );
  });

before(async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, [join(root, "examples/demo/dist/main.js")], {
    env: { PATH: process.env.PATH, PORT: String(port), DEMO_BASE_URL: base },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.once("exit", (code) => reject(new Error(`demo server exited during startup (${code})`)));
    server.stdout.on("data", (d) => String(d).includes("demo connector") && resolve());
  });
  token = (
    await linkAccount({
      baseUrl: base,
      clientId: "muse-demo",
      clientSecret: "dev-only-secret-change-me",
      redirectUri: "http://127.0.0.1:8976/callback",
    })
  ).access_token;
});

after(async () => {
  if (!server?.pid || server.exitCode !== null || server.signalCode !== null) return;
  const exited = once(server, "exit");
  server.kill();
  await exited;
});

test("the validator passes every wire check against the demo server", async () => {
  const { code, stdout } = await validator([`${base}/mcp`, "--allow-http", "--wire-only", "--json", "--token", token]);
  assert.equal(code, 0, stdout);
  const report = JSON.parse(stdout);
  assert.deepEqual(
    report.results.map((r) => [r.id, r.status]),
    [
      ["endpoint.https", "pass"],
      ["wire.challenge", "pass"],
      ["wire.prm", "pass"],
      ["wire.asm", "pass"],
      ["wire.auth", "pass"],
      ["wire.readonly", "pass"],
    ],
  );
});

test("a path that is not the MCP endpoint fails the 401 challenge check", async () => {
  const { code, stdout } = await validator([`${base}/not-mcp`, "--allow-http", "--wire-only"]);
  assert.equal(code, 1);
  assert.match(stdout, /✖ Unauthenticated request is challenged with 401/);
});

test("a token for the demo is rejected once tampered with", async () => {
  const { code, stdout } = await validator([`${base}/mcp`, "--allow-http", "--wire-only", "--token", `${token}x`]);
  assert.equal(code, 1);
  assert.match(stdout, /token rejected/);
});

test("the validator passes a full run using only assets served by the demo", async () => {
  const { code, stdout } = await validator([
    `${base}/mcp`, "--allow-http", "--json", "--token", token,
    "--icon", `${base}/icon.svg`, "--website", `${base}/`,
    "--privacy", `${base}/privacy`, "--terms", `${base}/terms`,
    "--support", `${base}/support`, "--work-email", "review@example.com",
    "--prompt", "What needs attention on my demo account?",
  ]);
  assert.equal(code, 0, stdout);
  const report = JSON.parse(stdout);
  assert.deepEqual(report.summary, { pass: 12, warn: 1, fail: 0, skip: 0 });
  assert.deepEqual(report.results.filter(({ status }) => status === "warn").map(({ id }) => id), ["metadata.support"]);
  assert.deepEqual(report.results.filter(({ id }) => id.startsWith("assets.")).map(({ id }) => id).sort(), [
    "assets.icon", "assets.privacy", "assets.terms", "assets.website",
  ]);
});
