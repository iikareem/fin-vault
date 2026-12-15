import { test } from "node:test";
import assert from "node:assert/strict";
import { validateAttachmentFile } from "./attachments.ts";

function file(name: string, type: string, size: number) {
  return new File([new Uint8Array(Math.min(size, 64))], name, { type });
}

test("accepts jpeg under the size limit", () => {
  const f = file("r.jpg", "image/jpeg", 1024);
  Object.defineProperty(f, "size", { value: 1024 });
  assert.equal(validateAttachmentFile(f), "ok");
});

test("rejects unsupported mime types", () => {
  assert.equal(validateAttachmentFile(file("x.txt", "text/plain", 10)), "bad_mime");
});

test("rejects files over 5 MB", () => {
  const f = file("big.png", "image/png", 64);
  Object.defineProperty(f, "size", { value: 5 * 1024 * 1024 + 1 });
  assert.equal(validateAttachmentFile(f), "too_large");
});
