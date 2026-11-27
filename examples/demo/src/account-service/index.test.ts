import assert from "node:assert/strict";
import { test } from "node:test";
import { DEMO_USER_ID, InMemoryAccountService } from "./index.js";
import { READ_SCOPE } from "../config.js";
import { getAccountReport } from "../tools.js";

test("the report is derived from the linked user's account and ordered by date", () => {
  const accounts = new InMemoryAccountService();
  const report = accounts.getReport(DEMO_USER_ID);
  assert.ok(report);
  assert.equal(report.owner, "Demo User");
  assert.equal(report.status, "active");
  assert.deepEqual(report.needsAttention, [{
    invoiceId: "INV-1042",
    message: "Invoice INV-1042 is overdue (due 2026-11-15).",
  }]);
  assert.deepEqual(report.recentActivity.map(({ id }) => id), ["ACT-3", "ACT-2", "ACT-1"]);
  assert.deepEqual(report.invoices.map(({ status }) => status), ["open", "overdue", "paid"]);
  assert.equal(accounts.getReport("demo-001"), undefined, "an account ID is not a user ID");
  assert.equal(accounts.getReport("unknown"), undefined);
});

test("reading and editing a returned report leaves the fixture and other snapshots intact", () => {
  const accounts = new InMemoryAccountService();
  const before = accounts.getReport(DEMO_USER_ID);
  const changed = accounts.getReport(DEMO_USER_ID);
  assert.deepEqual(changed, before);
  assert.ok(changed);
  changed.invoices[0]!.status = "paid";
  changed.recentActivity[0]!.description = "changed";
  changed.needsAttention.pop();
  assert.deepEqual(accounts.getReport(DEMO_USER_ID), before);
});

test("the report tool checks scope before resolving the token's user", () => {
  const auth = { token: "token", clientId: "client", extra: { userId: DEMO_USER_ID } };
  const unusedService = { getReport: () => assert.fail("account lookup without scope") };
  for (const caller of [undefined, { ...auth, scopes: [] }, { ...auth, scopes: ["write:account"] }]) {
    const result = getAccountReport(unusedService, caller);
    assert.equal(result.isError, true);
    assert.equal(result.structuredContent, undefined);
  }
  const accounts = new InMemoryAccountService();
  assert.equal(getAccountReport(accounts, { ...auth, extra: undefined, scopes: [READ_SCOPE] }).isError, true);
  const result = getAccountReport(accounts, { ...auth, scopes: [READ_SCOPE] });
  assert.equal(result.isError, undefined);
  assert.match(result.content[0]?.type === "text" ? result.content[0].text : "", /1 item needs attention.*INV-1042 is overdue/);
});
