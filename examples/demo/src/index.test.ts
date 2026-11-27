import { test } from "node:test";
import assert from "node:assert/strict";
import { name } from "./index.js";

test("@musekit/demo loads", () => {
  assert.equal(name, "@musekit/demo");
});
