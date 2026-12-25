import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isWidgetSummary,
  passthroughHeaders,
  widgetServerError,
} from "./widget-proxy.ts";

test("only the widget summary path is treated as the widget contract", () => {
  assert.equal(isWidgetSummary(["v1", "widget-summary"]), true);
  assert.equal(isWidgetSummary(["widget-token"]), false);
  assert.equal(isWidgetSummary(["v1", "widget-summary", "x"]), false);
});

test("Retry-After always passes, Cache-Control only for widget paths", () => {
  const upstream = new Headers({
    "retry-after": "120",
    "cache-control": "private, no-store",
  });
  assert.deepEqual(passthroughHeaders(["v1", "widget-summary"], upstream), [
    ["retry-after", "120"],
    ["cache-control", "private, no-store"],
  ]);
  assert.deepEqual(passthroughHeaders(["widget-token"], upstream), [
    ["retry-after", "120"],
    ["cache-control", "private, no-store"],
  ]);
  assert.deepEqual(passthroughHeaders(["transactions"], upstream), [
    ["retry-after", "120"],
  ]);
  assert.deepEqual(passthroughHeaders(["widget-token"], new Headers()), []);
});

test("an unreachable API answers in the contract shape", async () => {
  const res = widgetServerError();
  assert.equal(res.status, 500);
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await res.json(), {
    error: { code: "server_error", message: "Something went wrong" },
  });
});
