import test from "node:test";
import assert from "node:assert/strict";
import { formatAccountLabel } from "../src/lib/format.ts";

test("formatAccountLabel omits raw UUIDs and disambiguates exact duplicates", () => {
  const accounts = [
    { id: "a1b2c3d4-0001", name: "HDFC Savings", currency: "INR", accountMask: "4821" },
    { id: "e5f6g7h8-0002", name: "Cash", currency: "INR", accountMask: null },
    { id: "i9j0k1l2-0003", name: "Cash", currency: "INR", accountMask: null },
  ];

  assert.equal(formatAccountLabel(accounts[0], accounts), "HDFC Savings · ••4821 · INR");
  assert.equal(formatAccountLabel(accounts[1], accounts), "Cash · INR (#1)");
  assert.equal(formatAccountLabel(accounts[2], accounts), "Cash · INR (#2)");
});
