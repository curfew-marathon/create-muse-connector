import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { parseImage, parsePng, parseSvg } from "./image.js";
import { makePng, makeSvg } from "./testing.js";

describe("parsePng", () => {
  test("reads width and height from IHDR", () => {
    assert.deepEqual(parsePng(makePng(512, 512)), { kind: "png", width: 512, height: 512, problems: [] });
    assert.equal(parsePng(makePng(511, 4096))?.width, 511);
    assert.equal(parsePng(makePng(511, 4096))?.height, 4096);
  });
  test("rejects non-PNG and truncated data", () => {
    assert.equal(parsePng(Buffer.from("GIF89a....................")), undefined);
    assert.equal(parsePng(makePng(512, 512).subarray(0, 20)), undefined);
  });
  test("flags a PNG whose first chunk is not IHDR", () => {
    const png = makePng(512, 512);
    png.write("XXXX", 12, "latin1");
    assert.deepEqual(parsePng(png)?.problems, ["first chunk is not IHDR"]);
  });
});

describe("parseSvg", () => {
  test("reads width/height attributes, with or without px", () => {
    assert.equal(parseSvg(makeSvg('width="512" height="512"'))?.width, 512);
    assert.equal(parseSvg(makeSvg('width="64px" height="64px"'))?.height, 64);
  });
  test("falls back to viewBox", () => {
    const info = parseSvg(makeSvg('viewBox="0 0 24 24"'));
    assert.deepEqual([info?.width, info?.height], [24, 24]);
  });
  test("relative units give no dimensions", () => {
    assert.equal(parseSvg(makeSvg('width="100%" height="100%"'))?.width, undefined);
  });
  test("flags a missing namespace, missing close tag and scripts", () => {
    assert.match(parseSvg(Buffer.from('<svg width="1" height="1"></svg>'))!.problems.join(), /xmlns/);
    assert.match(parseSvg(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><g>'))!.problems.join(), /closing/);
    assert.match(parseSvg(makeSvg('width="1" height="1"', "<script>alert(1)</script>"))!.problems.join(), /script/);
    assert.match(parseSvg(makeSvg('width="1" height="1" onload="x()"'))!.problems.join(), /script/);
  });
  test("handles a BOM and rejects non-SVG text", () => {
    assert.ok(parseSvg(Buffer.concat([Buffer.from("﻿"), makeSvg()])));
    assert.equal(parseSvg(Buffer.from("<html><body>hi</body></html>")), undefined);
  });
  test("parseImage tells formats apart", () => {
    assert.equal(parseImage(makePng(512, 512))?.kind, "png");
    assert.equal(parseImage(makeSvg())?.kind, "svg");
    assert.equal(parseImage(Buffer.from("nope")), undefined);
  });
});
