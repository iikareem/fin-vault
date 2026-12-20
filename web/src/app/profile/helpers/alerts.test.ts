import { test } from "node:test";
import assert from "node:assert/strict";
import { normalize, nextDay, status } from "./alerts.ts";

test("quick dates cross month and year boundaries in the Cairo calendar", () => {
  assert.equal(nextDay("2026-12-31"), "2027-01-01");
  assert.equal(nextDay("2028-02-28"), "2028-02-29");
});
test("duplicate title comparison ignores punctuation and case", () => {
  assert.equal(
    normalize("Avengers: DOOMSDAY"),
    normalize(" Avengers Doomsday "),
  );
  assert.notEqual(
    normalize("Avengers Doomsday"),
    normalize("Avengers Doomsday Infinity Vision"),
  );
});
test("the end of a time window expires pending alerts but preserves sent history", () => {
  const a = {
    id: "1",
    movie: "Doomsday",
    cinema: "mall-of-egypt",
    day: "2026-12-21",
    start: "17:00",
    end: "20:00",
    booking: null,
    matchedTime: null,
    scheduleUrl: "",
  };
  const now = { day: a.day, time: "20:00" };
  assert.equal(status(a, { ...now, time: "19:59" }), "watching");
  assert.equal(status(a, now), "expired");
  assert.equal(status({ ...a, booking: "booking" }, now), "sent");
});
