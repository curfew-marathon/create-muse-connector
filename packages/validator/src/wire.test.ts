import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { parseBearerChallenge } from "./checks/wire.js";
import { schemeProblem } from "./http.js";
import { closeFakes, startFake, GOOD_TOKEN, type Fake, type FakeOptions } from "./testing.js";
import { validate } from "./validate.js";
import type { Report } from "./types.js";

let fake: Fake | undefined;
afterEach(async () => {
  await closeFakes();
  fake = undefined;
});

async function run(options: FakeOptions = {}, extra: { token?: string | null; allowHttp?: boolean } = {}): Promise<Report> {
  fake = await startFake(options);
  return validate({
    endpoint: fake.endpoint,
    allowHttp: extra.allowHttp ?? true,
    wireOnly: true,
    token: extra.token === null ? undefined : (extra.token ?? GOOD_TOKEN),
    timeoutMs: 2000,
  });
}
const get = (r: Report, id: string) => r.results.find((x) => x.id === id)!;

describe("full handshake", () => {
  test("a conforming connector passes every wire check", async () => {
    const report = await run();
    assert.equal(report.ok, true);
    for (const id of ["endpoint.https", "wire.challenge", "wire.prm", "wire.asm", "wire.auth", "wire.readonly"]) {
      assert.equal(get(report, id).status, "pass", `${id}: ${get(report, id).detail}`);
    }
    assert.match(get(report, "wire.auth").detail, /1 tool\(s\): read_thing/);
  });

  test("the handshake sends initialize, notifications/initialized and tools/list, never tools/call", async () => {
    await run();
    assert.deepEqual(fake!.methods.slice(1), ["initialize", "notifications/initialized", "tools/list"]);
    assert.ok(!fake!.methods.includes("tools/call"));
  });

  test("without a token the authenticated probe is skipped, not failed", async () => {
    const report = await run({}, { token: null });
    assert.equal(get(report, "wire.auth").status, "skip");
    assert.equal(report.ok, true);
  });
});

describe("401 challenge", () => {
  const cases: Array<[string, FakeOptions, RegExp]> = [
    ["server answers 200 instead of 401", { challenge: "200" }, /expected 401, got 200/],
    ["401 without WWW-Authenticate", { challenge: "no-header" }, /no WWW-Authenticate/],
    ["non-Bearer scheme", { challenge: "basic" }, /not a Bearer challenge/],
    ["Bearer without resource_metadata", { challenge: "no-metadata-param" }, /resource_metadata/],
    ["resource_metadata at the wrong path", { challenge: "wrong-path" }, /expected \/\.well-known\/oauth-protected-resource/],
  ];
  for (const [name, options, expected] of cases) {
    test(`fails: ${name}`, async () => {
      const report = await run(options);
      assert.equal(get(report, "wire.challenge").status, "fail");
      assert.match(get(report, "wire.challenge").detail, expected);
      assert.equal(report.ok, false);
    });
  }

  test("warns, but does not fail, when resource_metadata is on another origin", async () => {
    const report = await run({ challenge: "foreign-origin", prm: "ok" });
    assert.equal(get(report, "wire.challenge").status, "warn");
    assert.match(get(report, "wire.challenge").detail, /differs from endpoint origin/);
  });

  test("an unreachable endpoint is a clean failure, not an exception", async () => {
    const report = await validate({ endpoint: "http://127.0.0.1:1/mcp", allowHttp: true, wireOnly: true, timeoutMs: 1000 });
    assert.equal(get(report, "wire.challenge").status, "fail");
    assert.match(get(report, "wire.challenge").detail, /request failed/);
  });
});

describe("discovery metadata", () => {
  test("protected resource metadata: 404, bad JSON, missing authorization_servers all fail", async () => {
    for (const prm of ["404", "bad-json", "no-servers"] as const) {
      const report = await run({ prm });
      assert.equal(get(report, "wire.prm").status, "fail", prm);
    }
  });

  test("a resource on a foreign origin warns (catches a wrong PUBLIC_BASE_URL)", async () => {
    const report = await run({ prm: "foreign-resource" });
    assert.equal(get(report, "wire.prm").status, "warn");
    assert.match(get(report, "wire.prm").detail, /PUBLIC_BASE_URL/);
    assert.equal(report.ok, true);
  });

  test("authorization server metadata: no S256, issuer mismatch, missing token_endpoint, 404 all fail", async () => {
    const expected: Record<string, RegExp> = {
      "no-s256": /S256/,
      "issuer-mismatch": /does not match/,
      "no-token-endpoint": /token_endpoint/,
      "404": /404/,
    };
    for (const [asm, pattern] of Object.entries(expected)) {
      const report = await run({ asm: asm as FakeOptions["asm"] });
      assert.equal(get(report, "wire.asm").status, "fail", asm);
      assert.match(get(report, "wire.asm").detail, pattern, asm);
    }
  });

  test("with no usable authorization server the AS check is skipped", async () => {
    assert.equal(get(await run({ prm: "no-servers" }), "wire.asm").status, "skip");
  });
});

describe("authenticated handshake", () => {
  test("a rejected token fails with a hint", async () => {
    const report = await run({}, { token: "wrong" });
    assert.equal(get(report, "wire.auth").status, "fail");
    assert.match(get(report, "wire.auth").detail, /401.*scope, audience and expiry/);
  });
  test("an empty tool list fails", async () => {
    assert.match(get(await run({ tools: "empty" }), "wire.auth").detail, /no tools/);
  });
  test("a tools/list error fails", async () => {
    const r = get(await run({ tools: "error" }), "wire.auth");
    assert.equal(r.status, "fail");
    assert.match(r.detail, /boom/);
  });
  test("a tool without readOnlyHint warns but does not fail the run", async () => {
    const report = await run({ tools: "writable" });
    assert.equal(get(report, "wire.readonly").status, "warn");
    assert.equal(report.ok, true);
  });
});

describe("https rule", () => {
  test("http without --allow-http fails and sends no request at all (the token is never sent in clear)", async () => {
    const report = await run({}, { allowHttp: false });
    assert.equal(get(report, "endpoint.https").status, "fail");
    assert.equal(get(report, "wire.skipped").status, "skip");
    assert.deepEqual(fake!.requests, []);
  });

  test("schemeProblem allows http only for loopback with --allow-http", () => {
    const u = (s: string) => new URL(s);
    assert.equal(schemeProblem(u("https://example.com"), false), undefined);
    assert.equal(schemeProblem(u("http://127.0.0.1:3000"), true), undefined);
    assert.equal(schemeProblem(u("http://localhost"), true), undefined);
    assert.match(schemeProblem(u("http://localhost"), false)!, /https/);
    assert.match(schemeProblem(u("http://example.com"), true)!, /only applies to localhost/);
  });

  test("an invalid endpoint URL fails cleanly", async () => {
    const report = await validate({ endpoint: "not a url", wireOnly: true });
    assert.equal(get(report, "endpoint.https").status, "fail");
  });
});

describe("parseBearerChallenge", () => {
  test("parses quoted and bare parameters, case-insensitively", () => {
    assert.deepEqual(parseBearerChallenge('Bearer error="invalid_token", scope="a b", resource_metadata="https://x/y"'), {
      error: "invalid_token",
      scope: "a b",
      resource_metadata: "https://x/y",
    });
    assert.deepEqual(parseBearerChallenge("bearer realm=api"), { realm: "api" });
  });
  test("rejects other schemes and null", () => {
    assert.equal(parseBearerChallenge('Basic realm="x"'), undefined);
    assert.equal(parseBearerChallenge(null), undefined);
    assert.equal(parseBearerChallenge("Bearerish x=1"), undefined);
  });
});
