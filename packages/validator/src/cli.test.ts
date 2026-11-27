import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { closeFakes, GOOD_TOKEN, makePng, startFake } from "./testing.js";

const CLI = fileURLToPath(new URL("./cli.js", import.meta.url));
afterEach(closeFakes);

// Async on purpose: the fake server lives in this process, so a blocking spawn would deadlock.
function cli(args: string[], env: Record<string, string> = {}): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, [CLI, ...args], { env: { PATH: process.env["PATH"] ?? "", ...env } }, (error, stdout, stderr) => {
      resolve({ code: error ? ((error as { code?: number }).code ?? 1) : 0, stdout, stderr });
    });
  });
}

const page = { status: 200, type: "text/html", body: "ok" };
const submission = (base: string) => [
  "--icon", `${base}/icon.png`,
  "--website", `${base}/`,
  "--privacy", `${base}/privacy`,
  "--terms", `${base}/terms`,
  "--support", "help@acme-corp.example",
  "--work-email", "jane@acme-corp.example",
  "--prompt", "Summarize what needs attention on my account",
];
const site = { "/icon.png": { status: 200, type: "image/png", body: makePng(512, 512) }, "/": page, "/privacy": page, "/terms": page };

describe("muse-validate CLI", () => {
  test("exits 0 and prints a checklist when every required check passes", async () => {
    const fake = await startFake({ routes: site });
    const { code, stdout } = await cli([fake.endpoint, "--allow-http", "--token", GOOD_TOKEN, ...submission(fake.base)]);
    assert.equal(code, 0, stdout);
    assert.match(stdout, /✔ Unauthenticated request is challenged with 401/);
    assert.match(stdout, /✔ Authenticated initialize -> tools\/list succeeds/);
    assert.match(stdout, /Check by hand/);
    assert.match(stdout, /0 failed.*OK/);
  });

  test("exits 1 and names the failing check when a required check fails", async () => {
    const fake = await startFake({ routes: { ...site, "/privacy": { status: 404 } } });
    const { code, stdout } = await cli([fake.endpoint, "--allow-http", "--token", GOOD_TOKEN, ...submission(fake.base)]);
    assert.equal(code, 1);
    assert.match(stdout, /✖ Privacy Policy URL is publicly reachable/);
    assert.match(stdout, /NOT READY/);
  });

  test("warnings alone do not change the exit code", async () => {
    const fake = await startFake({ routes: site });
    const args = submission(fake.base).map((a) => (a === "jane@acme-corp.example" ? "jane@gmail.com" : a));
    const { code, stdout } = await cli([fake.endpoint, "--allow-http", ...args]);
    assert.equal(code, 0);
    assert.match(stdout, /free consumer domain/);
  });

  test("--json prints a parseable report and never includes the token", async () => {
    const fake = await startFake({ routes: site });
    const { code, stdout } = await cli([fake.endpoint, "--allow-http", "--wire-only", "--json", "--token", GOOD_TOKEN]);
    assert.equal(code, 0);
    const report = JSON.parse(stdout) as { ok: boolean; results: Array<{ id: string; status: string }> };
    assert.equal(report.ok, true);
    assert.ok(report.results.some((r) => r.id === "wire.auth" && r.status === "pass"));
    assert.ok(!stdout.includes(GOOD_TOKEN));
  });

  test("the token can come from MUSE_VALIDATE_TOKEN", async () => {
    const fake = await startFake();
    const { stdout } = await cli([fake.endpoint, "--allow-http", "--wire-only", "--json"], { MUSE_VALIDATE_TOKEN: GOOD_TOKEN });
    const report = JSON.parse(stdout) as { results: Array<{ id: string; status: string }> };
    assert.equal(report.results.find((r) => r.id === "wire.auth")?.status, "pass");
  });

  test("http endpoint without --allow-http exits 1 and contacts nothing", async () => {
    const fake = await startFake();
    const { code, stdout } = await cli([fake.endpoint, "--wire-only", "--token", GOOD_TOKEN]);
    assert.equal(code, 1);
    assert.match(stdout, /must use https/);
    assert.deepEqual(fake.requests, []);
  });

  test("usage errors exit 2: unknown flag, no endpoint, two endpoints, bad --timeout", async () => {
    for (const args of [["http://x", "--bogus"], [], ["http://a", "http://b"], ["http://x", "--timeout", "abc"]]) {
      const { code, stderr } = await cli(args);
      assert.equal(code, 2, args.join(" "));
      assert.match(stderr, /Usage: muse-validate/);
    }
  });

  test("--help exits 0 and documents every flag", async () => {
    const { code, stdout } = await cli(["--help"]);
    assert.equal(code, 0);
    for (const flag of ["--token", "--allow-http", "--wire-only", "--icon", "--website", "--privacy", "--terms", "--support", "--work-email", "--prompt", "--json", "--timeout"]) {
      assert.ok(stdout.includes(flag), flag);
    }
  });
});
