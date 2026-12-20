import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
const origin = "https://fin.example";
const schedule = "https://egy.voxcinemas.com/showtimes?c=mall-of-egypt&d=20261221";

async function click(url, rejectExternal = false) {
  const events = {};
  const opened = [];
  const self = {
    location: { origin },
    addEventListener(name, fn) { events[name] = fn; },
    clients: {
      matchAll: async () => [],
      async openWindow(target) {
        if (rejectExternal && target === schedule) throw new Error("blocked");
        opened.push(target);
      },
    },
  };
  runInNewContext(script, { self, URL });
  let task;
  events.notificationclick({
    notification: { data: { url }, close() {} },
    waitUntil(promise) { task = promise; },
  });
  await task;
  return opened;
}

test("opens the dated VOX schedule and falls back to Helpers on failure", async () => {
  assert.deepEqual(await click(schedule), [schedule]);
  assert.deepEqual(await click(schedule, true), ["/profile/helpers/movies"]);
});

test("keeps reminders local and rejects unrelated external targets", async () => {
  assert.deepEqual(await click("/profile/notifications"), [origin + "/profile/notifications"]);
  for (const url of ["//example.org",schedule + "&redirect=bad","https://egy.voxcinemas.com/showtimes"]) {
    assert.deepEqual(await click(url), [origin + "/"]);
  }
});
