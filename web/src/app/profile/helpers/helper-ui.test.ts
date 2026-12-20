import { test } from "node:test";
import assert from "node:assert/strict";
import { displayDay, formatQuote, upcomingBillingDate } from "./helper-ui.ts";

test("helper dates stay on the stored calendar day", () => {
  assert.match(displayDay("2026-02-28", false), /28/);
  assert.match(displayDay("2028-02-29", false), /29/);
});

test("missing quotes are shown as unknown rather than a made-up price", () => {
  assert.equal(formatQuote(null, false), "—");
  assert.equal(formatQuote(Number.NaN, false), "—");
});

test("subscription prefill keeps a future first renewal date", () => {
  assert.equal(upcomingBillingDate("2026-12-20", 31), "2026-12-31");
  assert.equal(upcomingBillingDate("2026-12-20", 5), "2027-01-05");
  assert.equal(upcomingBillingDate("2026-02-20", 31), "2026-02-28");
});
