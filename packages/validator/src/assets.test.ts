import { afterEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONSUMER_DOMAINS } from "./checks/metadata.js";
import { closeFakes, startFake, makePng, makeSvg, type Fake, type FakeOptions } from "./testing.js";
import { validate } from "./validate.js";
import type { Report, ValidateOptions } from "./types.js";

let fake: Fake | undefined;
afterEach(async () => {
  await closeFakes();
  fake = undefined;
});

const png = (b: Buffer) => ({ status: 200, type: "image/png", body: b });
const page = { status: 200, type: "text/html", body: "<html></html>" };
const KIB = 1024;

/** Runs the asset + metadata checks against a fake site; `overrides` replace the fully valid defaults. */
async function run(routes: FakeOptions["routes"] = {}, overrides: Partial<ValidateOptions> = {}): Promise<Report> {
  fake = await startFake({
    routes: { "/icon.png": png(makePng(512, 512)), "/": page, "/privacy": page, "/terms": page, ...routes },
  });
  return validate({
    endpoint: fake.endpoint,
    allowHttp: true,
    icon: `${fake.base}/icon.png`,
    website: `${fake.base}/`,
    privacy: `${fake.base}/privacy`,
    terms: `${fake.base}/terms`,
    support: "support@acme-corp.example",
    workEmail: "jane@acme-corp.example",
    prompts: ["Summarize what needs attention on my account"],
    timeoutMs: 2000,
    ...overrides,
  });
}
const get = (r: Report, id: string) => r.results.find((x) => x.id === id)!;

describe("a fully valid submission", () => {
  test("every asset and metadata check passes (the wire probe is skipped without a token)", async () => {
    const report = await run();
    for (const r of report.results.filter((x) => x.group === "assets" || x.group === "metadata")) {
      assert.equal(r.status, "pass", `${r.id}: ${r.detail}`);
    }
    assert.ok(report.manual.length > 0);
  });
});

describe("icon", () => {
  const icon = async (file: Buffer, type = "image/png") => get(await run({ "/icon.png": { status: 200, type, body: file } }), "assets.icon");

  test("512x512 PNG passes", async () => assert.equal((await icon(makePng(512, 512))).status, "pass"));
  test("a larger square PNG passes with a scale-down warning", async () => {
    const r = await icon(makePng(1024, 1024));
    assert.equal(r.status, "warn");
    assert.match(r.detail, /scaled down/);
    assert.equal((await icon(makePng(4096, 4096))).status, "warn");
  });
  test("non-square PNG fails", async () => assert.match((await icon(makePng(511, 512))).detail, /not square/));
  test("too small and too large fail", async () => {
    assert.match((await icon(makePng(256, 256))).detail, /smaller than 512/);
    assert.match((await icon(makePng(4097, 4097))).detail, /larger than 4096/);
  });
  test("256 KiB passes and 256 KiB + 1 byte fails (boundary)", async () => {
    assert.equal((await icon(makePng(512, 512, 256 * KIB))).status, "pass");
    const over = await icon(makePng(512, 512, 256 * KIB + 1));
    assert.equal(over.status, "fail");
    assert.match(over.detail, /exceeds the 256 KiB limit/);
  });
  test("an oversized icon is reported even when it is much larger than the read cap", async () => {
    const r = await icon(makePng(512, 512, 5 * 1024 * KIB));
    assert.equal(r.status, "fail");
    assert.match(r.detail, /larger than 4 MiB/);
  });
  test("a non-image fails", async () => assert.match((await icon(Buffer.from("<html>hi</html>"), "text/html")).detail, /not a PNG or SVG/));
  test("SVG: square passes; non-square, script and missing dimensions behave", async () => {
    assert.equal((await icon(makeSvg(), "image/svg+xml")).status, "pass");
    assert.match((await icon(makeSvg('width="512" height="256"'), "image/svg+xml")).detail, /not square/);
    assert.match((await icon(makeSvg('width="512" height="512"', "<script>1</script>"), "image/svg+xml")).detail, /script/);
    assert.equal((await icon(makeSvg(""), "image/svg+xml")).status, "warn");
  });
  test("a local file path works, a missing one fails, and none given fails", async () => {
    const dir = await mkdtemp(join(tmpdir(), "muse-icon-"));
    const file = join(dir, "icon.png");
    await writeFile(file, makePng(512, 512));
    assert.equal(get(await run({}, { icon: file }), "assets.icon").status, "pass");
    assert.match(get(await run({}, { icon: join(dir, "nope.png") }), "assets.icon").detail, /cannot read/);
    assert.match(get(await run({}, { icon: undefined }), "assets.icon").detail, /required/);
  });
  test("an icon URL that 404s fails", async () => {
    assert.match(get(await run({ "/icon.png": { status: 404 } }), "assets.icon").detail, /404/);
  });
});

describe("public URLs", () => {
  test("a 404 Privacy Policy fails the run", async () => {
    const report = await run({ "/privacy": { status: 404 } });
    assert.equal(get(report, "assets.privacy").status, "fail");
    assert.match(get(report, "assets.privacy").detail, /404/);
    assert.equal(report.ok, false);
  });
  test("each of website, privacy and terms is checked independently", async () => {
    const report = await run({ "/terms": { status: 500 } });
    assert.equal(get(report, "assets.website").status, "pass");
    assert.equal(get(report, "assets.privacy").status, "pass");
    assert.equal(get(report, "assets.terms").status, "fail");
  });
  test("a redirect to a 200 page passes and says so", async () => {
    const report = await run({ "/privacy": { status: 301, location: "/privacy-v2" }, "/privacy-v2": page });
    assert.equal(get(report, "assets.privacy").status, "pass");
    assert.match(get(report, "assets.privacy").detail, /redirected to .*privacy-v2/);
  });
  test("a redirect to a 404 fails", async () => {
    const report = await run({ "/privacy": { status: 302, location: "/gone" } });
    assert.equal(get(report, "assets.privacy").status, "fail");
  });
  test("missing, malformed and non-http URLs fail", async () => {
    assert.match(get(await run({}, { privacy: undefined }), "assets.privacy").detail, /required/);
    assert.match(get(await run({}, { terms: "not a url" }), "assets.terms").detail, /not a valid URL/);
    assert.match(get(await run({}, { website: "ftp://example.com" }), "assets.website").detail, /unsupported scheme/);
  });
  test("an unreachable host fails cleanly", async () => {
    assert.equal(get(await run({}, { website: "http://127.0.0.1:1/" }), "assets.website").status, "fail");
  });
  test("a plain-http page warns when --allow-http is off", async () => {
    const report = await run({}, { allowHttp: false });
    assert.equal(get(report, "assets.privacy").status, "warn");
  });
});

describe("metadata", () => {
  test("a free consumer work email warns but does not fail", async () => {
    for (const domain of ["gmail.com", "outlook.com", "Hotmail.com"]) {
      const report = await run({}, { workEmail: `jane@${domain}` });
      assert.equal(get(report, "metadata.workEmail").status, "warn", domain);
      assert.match(get(report, "metadata.workEmail").detail, /free consumer domain/);
      assert.equal(report.ok, true);
    }
    assert.ok(CONSUMER_DOMAINS.has("gmail.com") && CONSUMER_DOMAINS.has("outlook.com"));
  });
  test("a malformed or missing work email fails", async () => {
    for (const bad of ["jane", "jane@", "@acme.example", "jane@acme", "a b@acme.example"]) {
      assert.equal(get(await run({}, { workEmail: bad }), "metadata.workEmail").status, "fail", bad);
    }
    assert.equal(get(await run({}, { workEmail: undefined }), "metadata.workEmail").status, "fail");
  });
  test("support accepts an email or an https URL, warns on http, rejects the rest", async () => {
    assert.equal(get(await run({}, { support: "help@acme.example" }), "metadata.support").status, "pass");
    assert.equal(get(await run({}, { support: "https://acme.example/help" }), "metadata.support").status, "pass");
    assert.equal(get(await run({}, { support: "http://acme.example/help" }), "metadata.support").status, "warn");
    assert.equal(get(await run({}, { support: "call us" }), "metadata.support").status, "fail");
    assert.equal(get(await run({}, { support: undefined }), "metadata.support").status, "fail");
  });
  test("example prompts: required, non-empty, short ones warn", async () => {
    assert.equal(get(await run({}, { prompts: [] }), "metadata.prompts").status, "fail");
    assert.equal(get(await run({}, { prompts: ["   "] }), "metadata.prompts").status, "fail");
    assert.equal(get(await run({}, { prompts: ["hi"] }), "metadata.prompts").status, "warn");
    assert.equal(get(await run({}, { prompts: ["Show my overdue invoices", "What changed this week on my account?"] }), "metadata.prompts").status, "pass");
  });
});

describe("--wire-only", () => {
  test("skips every asset and metadata check and the manual checklist", async () => {
    const report = await run({}, { wireOnly: true, icon: undefined, privacy: undefined });
    assert.ok(report.results.every((r) => r.group === "endpoint" || r.group === "wire"));
    assert.deepEqual(report.manual, []);
  });
});
