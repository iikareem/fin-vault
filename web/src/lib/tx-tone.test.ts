import { test } from "node:test";
import assert from "node:assert/strict";
import { amountTone, txTone } from "./tx-tone.ts";

test("txTone follows the spec tint rules", () => {
  assert.equal(txTone({ type: "INCOME" }), "green");
  assert.equal(txTone({ type: "REIMBURSEMENT" }), "red");
  assert.equal(txTone({ type: "EXPENSE" }), "red");
  assert.equal(txTone({ type: "EXPENSE", fromSavings: true }), "amber");
  assert.equal(txTone({ type: "EXPENSE", categoryName: "Wallet transfer" }), "sky");
  assert.equal(txTone({ type: "EXPENSE", categoryName: "Cash withdrawal" }), "sky");
  assert.equal(txTone({ type: "EXPENSE", categoryName: "Outside loan" }), "sky");
  assert.equal(txTone({ type: "INCOME", categoryName: "Loan collected" }), "sky");
  assert.equal(txTone({ type: "TRACK" }), "neutral");
  assert.equal(txTone({ type: "SOMETHING_NEW" }), "neutral");
});

test("amountTone matches today's colors", () => {
  assert.equal(amountTone("INCOME"), "pos");
  assert.equal(amountTone("REIMBURSEMENT"), "neg");
  assert.equal(amountTone("TRACK"), "muted");
  assert.equal(amountTone("EXPENSE"), "neg");
});
