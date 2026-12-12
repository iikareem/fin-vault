import { test } from "node:test";
import assert from "node:assert/strict";
import { categoryLabel, categoryParts } from "./i18n.ts";

const t = (k: string) => k;

test("splits a known category into emoji + label", () => {
  assert.deepEqual(categoryParts({ name: "Groceries" }, "en", t), {
    emoji: "🛒",
    label: "Groceries",
  });
});

test("unknown category has no emoji", () => {
  assert.deepEqual(categoryParts({ name: "Unknown thing" }, "en", t), {
    emoji: null,
    label: "Unknown thing",
  });
});

test("Arabic uses nameAr", () => {
  assert.equal(
    categoryParts({ name: "Groceries", nameAr: "بقالة" }, "ar", t).label,
    "بقالة",
  );
});

test("parts recombine to categoryLabel exactly", () => {
  for (const name of ["Groceries", "Wallet transfer", "Cash withdrawal", "Savings", "Nope"]) {
    for (const locale of ["en", "ar"]) {
      const p = categoryParts({ name }, locale, t);
      const joined = p.emoji ? `${p.emoji} ${p.label}` : p.label;
      assert.equal(joined, categoryLabel({ name }, locale, t));
    }
  }
});
