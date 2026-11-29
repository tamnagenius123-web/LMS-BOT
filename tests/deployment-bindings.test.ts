import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const toml = (worker: string): string => readFileSync(`workers/${worker}/wrangler.toml`, "utf8");

test("the gateway binds USER_RUNTIME, the private vault, and the four domain workers", () => {
  const gateway = toml("gateway");
  assert.match(gateway, /name = "USER_RUNTIME"/);
  assert.match(gateway, /class_name = "UserRuntimeDO"/);
  assert.match(gateway, /new_sqlite_classes = \["UserRuntimeDO"\]/);
  assert.match(gateway, /binding = "VAULT"/);
  assert.match(gateway, /bucket_name = "lms-bot-vault"/);
  for (const [binding, service] of [
    ["COLLECTOR", "lms-bot-collector"],
    ["MEDIA", "lms-bot-media"],
    ["DIGEST", "lms-bot-digest"],
    ["STUDY", "lms-bot-study"],
  ] as const) {
    assert.match(gateway, new RegExp(`binding = "${binding}"`));
    assert.match(gateway, new RegExp(`service = "${service}"`));
  }
  assert.equal(gateway.includes('service = "lms-bot-gateway"'), false);
});

test("media shares the vault bucket, and the other domain workers bind nothing back", () => {
  const media = toml("media");
  assert.match(media, /binding = "VAULT"/);
  assert.match(media, /bucket_name = "lms-bot-vault"/);
  assert.equal(media.includes("durable_objects"), false);
  assert.equal(media.includes("services"), false);
  for (const worker of ["collector", "digest", "study"]) {
    const text = toml(worker);
    assert.equal(text.includes("durable_objects"), false, worker);
    assert.equal(text.includes("r2_buckets"), false, worker);
    assert.equal(text.includes("[[services]]"), false, worker);
  }
});
