import { test } from "node:test";
import assert from "node:assert/strict";
import { name } from "./index.js";

test("create-muse-connector loads", () => {
  assert.equal(name, "create-muse-connector");
});
