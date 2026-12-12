import { test } from "node:test";
import assert from "node:assert/strict";
import { auditSource } from "./ui-audit.mjs";

test("counts text under 12px (px and rem)", () => {
  assert.equal(auditSource("text-[11px] text-[12px] text-[0.65rem]").tinyText, 2);
});

test("counts ad-hoc radii only", () => {
  assert.equal(
    auditSource("rounded-[1.75rem] rounded-2xl rounded-card").adHocRadius,
    1,
  );
});

test("counts hard-coded palette colors, not tokens", () => {
  assert.equal(
    auditSource(
      "text-stone-800 bg-emerald-50/60 text-[var(--muted)] text-pos",
    ).palette,
    2,
  );
});

test("empty source is clean", () => {
  assert.deepEqual(auditSource(""), { tinyText: 0, adHocRadius: 0, palette: 0 });
});
